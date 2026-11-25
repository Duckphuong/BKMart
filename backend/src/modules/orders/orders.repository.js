import { exec, query, queryOne, oracledb } from "../../db/oracle.js";

const jsonBind = (value) => ({ val: JSON.stringify(value), type: oracledb.CLOB });
const rows = async (conn, sql, binds) => conn ? (await exec(conn, sql, binds)).rows : query(sql, binds);
const one = async (conn, sql, binds) => (await rows(conn, sql, binds))[0] ?? null;

// This user lock serializes checkouts from multiple tabs, keys and API processes.
export const lockBuyer = (conn, buyerId) => one(conn,
  `SELECT user_id FROM users WHERE user_id = :buyerId AND status = 'ACTIVE' FOR UPDATE`, { buyerId });

export const findCheckout = (conn, buyerId, checkoutId) => one(conn,
  `SELECT checkout_id, buyer_id, request_hash, items_json, response_json, cleanup_done
     FROM checkout_requests WHERE buyer_id = :buyerId AND checkout_id = :checkoutId`, { buyerId, checkoutId });

export const pendingCleanups = (buyerId, conn = null) => rows(conn,
  `SELECT checkout_id, buyer_id, items_json FROM checkout_requests
    WHERE cleanup_done = 0 AND response_json IS NOT NULL
      AND (:buyerId IS NULL OR buyer_id = :buyerId)
    ORDER BY created_at FETCH FIRST 100 ROWS ONLY`, { buyerId: buyerId ?? null });

export const markCleaned = (buyerId, checkoutId, conn = null) => rows(conn,
  `UPDATE checkout_requests SET cleanup_done = 1 WHERE buyer_id = :buyerId AND checkout_id = :checkoutId`,
  { buyerId, checkoutId });

export const insertCheckout = (conn, buyerId, checkoutId, requestHash, items) => exec(conn,
  `INSERT INTO checkout_requests (buyer_id, checkout_id, request_hash, items_json)
   VALUES (:buyerId, :checkoutId, :requestHash, :items)`,
  { buyerId, checkoutId, requestHash, items: jsonBind(items) });

export const finishCheckout = (conn, buyerId, checkoutId, response) => exec(conn,
  `UPDATE checkout_requests SET response_json = :response
    WHERE buyer_id = :buyerId AND checkout_id = :checkoutId`,
  { buyerId, checkoutId, response: jsonBind(response) });

export const lockProduct = (conn, productId) => one(conn,
  `SELECT product_id, shop_id, name, price, stock, status FROM products
    WHERE product_id = :productId FOR UPDATE`, { productId });

export const findShop = (conn, shopId) => one(conn,
  `SELECT shop_id, name, status FROM shops WHERE shop_id = :shopId`, { shopId });

export const sellerShop = (ownerId) => queryOne(
  `SELECT shop_id, status FROM shops WHERE owner_id = :ownerId`, { ownerId });

export const reserveStock = (conn, productId, quantity) => exec(conn,
  `UPDATE products SET stock = stock - :quantity, sold_count = sold_count + :quantity
    WHERE product_id = :productId AND status = 'ACTIVE' AND stock >= :quantity`, { productId, quantity });

export const lockVoucher = (conn, code) => one(conn,
  `SELECT voucher_id, code, shop_id, discount_type, discount_value, min_order_value,
          max_discount, quantity, used_count,
          CASE WHEN start_at <= SYSTIMESTAMP AND end_at > SYSTIMESTAMP THEN 1 ELSE 0 END AS in_date
     FROM vouchers WHERE code = :code FOR UPDATE`, { code });

export const useVoucher = (conn, voucherId) => exec(conn,
  `UPDATE vouchers SET used_count = used_count + 1
    WHERE voucher_id = :voucherId AND used_count < quantity
      AND start_at <= SYSTIMESTAMP AND end_at > SYSTIMESTAMP`, { voucherId });

export const availableVouchers = ({ shopId, subtotal }) => query(
  `SELECT voucher_id, code, shop_id, discount_type, discount_value, min_order_value,
          max_discount, quantity, used_count, start_at, end_at
     FROM vouchers WHERE used_count < quantity AND start_at <= SYSTIMESTAMP AND end_at > SYSTIMESTAMP
      AND (shop_id IS NULL OR shop_id = :shopId)
      AND (:subtotal IS NULL OR min_order_value <= :subtotal)
    ORDER BY end_at, voucher_id`, { shopId: shopId ?? null, subtotal: subtotal ?? null });

export async function insertOrder(conn, order) {
  const r = await exec(conn,
    `INSERT INTO orders (buyer_id, shop_id, voucher_id, subtotal, discount, shipping_fee, total,
                         receiver_name, receiver_phone, shipping_address, note)
     VALUES (:buyerId, :shopId, :voucherId, :subtotal, :discount, 0, :total,
             :receiverName, :receiverPhone, :shippingAddress, :note) RETURNING order_id INTO :id`,
    { ...order, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
  return r.outBinds.id[0];
}

export const insertItem = (conn, orderId, item) => exec(conn,
  `INSERT INTO order_items (order_id, product_id, quantity, unit_price, product_name)
   VALUES (:orderId, :productId, :quantity, :unitPrice, :productName)`,
  { orderId, productId: item.productId, quantity: item.quantity, unitPrice: item.price, productName: item.name });

export const insertPayment = (conn, orderId, method, amount) => exec(conn,
  `INSERT INTO payments (order_id, method, amount) VALUES (:orderId, :method, :amount)`, { orderId, method, amount });

const ORDER_COLUMNS = `o.order_id, o.buyer_id, o.shop_id, o.voucher_id, o.status, o.subtotal, o.discount,
  o.shipping_fee, o.total, o.receiver_name, o.receiver_phone, o.shipping_address, o.note, o.created_at, o.updated_at,
  s.name AS shop_name, u.full_name AS buyer_name, v.code AS voucher_code,
  pay.method AS payment_method, pay.status AS payment_status`;
const ORDER_JOINS = `JOIN shops s ON s.shop_id = o.shop_id JOIN users u ON u.user_id = o.buyer_id
  LEFT JOIN vouchers v ON v.voucher_id = o.voucher_id LEFT JOIN payments pay ON pay.order_id = o.order_id`;

export async function attachItems(conn, orders) {
  if (!orders.length) return orders;
  const items = await rows(conn,
    `SELECT oi.order_id, oi.product_id, oi.product_name, oi.quantity, oi.unit_price, oi.flash_sale_id,
            p.thumbnail_url FROM order_items oi JOIN products p ON p.product_id = oi.product_id
      JOIN JSON_TABLE(:ids, '$[*]' COLUMNS (id NUMBER PATH '$')) wanted ON wanted.id = oi.order_id
      ORDER BY oi.order_id, oi.product_id`, { ids: jsonBind(orders.map((o) => o.orderId)) });
  const byOrder = new Map(orders.map((o) => [o.orderId, { ...o, items: [] }]));
  for (const item of items) byOrder.get(item.orderId).items.push(item);
  return [...byOrder.values()];
}

export async function orderDetail(conn, orderId, buyerId = null, shopId = null) {
  const found = await rows(conn,
    `SELECT ${ORDER_COLUMNS} FROM orders o ${ORDER_JOINS}
      WHERE o.order_id = :orderId AND (:buyerId IS NULL OR o.buyer_id = :buyerId)
        AND (:shopId IS NULL OR o.shop_id = :shopId)`, { orderId, buyerId, shopId });
  return (await attachItems(conn, found))[0] ?? null;
}

export async function listOrders({ buyerId = null, shopId = null, status, from, to, page, pageSize }) {
  const where = `(:buyerId IS NULL OR o.buyer_id = :buyerId) AND (:shopId IS NULL OR o.shop_id = :shopId)
    AND (:status IS NULL OR o.status = :status)
    AND (:fromDate IS NULL OR o.created_at >= TO_DATE(:fromDate, 'YYYY-MM-DD'))
    AND (:toDate IS NULL OR o.created_at < TO_DATE(:toDate, 'YYYY-MM-DD') + 1)`;
  const binds = { buyerId, shopId, status: status ?? null, fromDate: from ?? null, toDate: to ?? null };
  const count = await queryOne(`SELECT COUNT(*) AS total FROM orders o WHERE ${where}`, binds);
  const found = await query(`SELECT ${ORDER_COLUMNS} FROM orders o ${ORDER_JOINS} WHERE ${where}
    ORDER BY o.created_at DESC, o.order_id DESC OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
  { ...binds, offset: (page - 1) * pageSize, limit: pageSize });
  return { items: await attachItems(null, found), total: count.total };
}

export const lockOrder = (conn, orderId, buyerId = null, shopId = null) => one(conn,
  `SELECT order_id, buyer_id, shop_id, voucher_id, status FROM orders
    WHERE order_id = :orderId AND (:buyerId IS NULL OR buyer_id = :buyerId)
      AND (:shopId IS NULL OR shop_id = :shopId) FOR UPDATE`, { orderId, buyerId, shopId });

export const orderItems = (conn, orderId) => rows(conn,
  `SELECT product_id, quantity, flash_sale_id FROM order_items WHERE order_id = :orderId ORDER BY product_id`, { orderId });

export const restoreStock = (conn, productId, quantity) => exec(conn,
  `UPDATE products SET stock = stock + :quantity, sold_count = sold_count - :quantity
    WHERE product_id = :productId AND sold_count >= :quantity`, { productId, quantity });

export const restoreVoucher = (conn, voucherId) => exec(conn,
  `UPDATE vouchers SET used_count = used_count - 1 WHERE voucher_id = :voucherId AND used_count > 0`, { voucherId });

export const setStatus = (conn, orderId, status) => exec(conn,
  `UPDATE orders SET status = :status WHERE order_id = :orderId`, { orderId, status });

export const cancelPayment = (conn, orderId) => exec(conn,
  `UPDATE payments SET status = CASE WHEN status = 'PAID' THEN 'REFUNDED'
    WHEN status = 'PENDING' THEN 'FAILED' ELSE status END WHERE order_id = :orderId`, { orderId });

export const collectCod = (conn, orderId) => exec(conn,
  `UPDATE payments SET status = 'PAID', paid_at = SYSTIMESTAMP
    WHERE order_id = :orderId AND method = 'COD' AND status = 'PENDING'`, { orderId });

export async function restoreFlashSale(conn, orderId, buyerId, flashSaleId, quantity) {
  const result = await exec(conn, `UPDATE flash_sales SET sold = sold - :quantity
    WHERE flash_sale_id = :flashSaleId AND sold >= :quantity`, { flashSaleId, quantity });
  if (result.rowsAffected !== 1) throw new Error("Không thể hoàn lượt flash sale; toàn bộ thao tác hủy đã rollback");
  await exec(conn, `DELETE FROM flash_sale_purchases
    WHERE flash_sale_id = :flashSaleId AND user_id = :buyerId AND order_id = :orderId`, { flashSaleId, buyerId, orderId });
}
