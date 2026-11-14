// F8 · Flash sale (TV4) — truy vấn Oracle.
// Kiểm soát đồng thời: UPDATE nguyên tử có điều kiện (sold < quantity) — cách đã chứng minh trong
// topics/04-concurrency là đúng (không oversell) và nhanh nhất (không giữ khóa qua nhiều round-trip).
import { query, queryOne, exec, oracledb } from "../../db/oracle.js";

// Trạng thái tính theo đồng hồ của DB (không tin đồng hồ của client)
const STATUS_SQL = `CASE WHEN SYSTIMESTAMP < fs.start_at THEN 'UPCOMING'
                         WHEN SYSTIMESTAMP > fs.end_at   THEN 'ENDED'
                         ELSE 'RUNNING' END`;

const SELECT_SALE = `
  SELECT fs.flash_sale_id, fs.product_id, fs.sale_price, fs.quantity, fs.sold, fs.start_at, fs.end_at,
         ${STATUS_SQL} AS status,
         p.name AS product_name, p.price AS original_price, p.thumbnail_url, p.stock, p.rating_avg,
         p.shop_id, s.name AS shop_name`;

const FROM_SALE = `
    FROM flash_sales fs
    JOIN products p ON p.product_id = fs.product_id
    JOIN shops s    ON s.shop_id = p.shop_id`;

/** Đợt đang chạy + sắp diễn ra trong 7 ngày tới. userId để biết người xem đã mua chưa. */
export function findCurrent(userId) {
  return query(
    `${SELECT_SALE},
            CASE WHEN EXISTS (SELECT 1 FROM flash_sale_purchases fp
                               WHERE fp.flash_sale_id = fs.flash_sale_id AND fp.user_id = :userId)
                 THEN 1 ELSE 0 END AS purchased
     ${FROM_SALE}
      WHERE fs.end_at >= SYSTIMESTAMP
        AND fs.start_at <= SYSTIMESTAMP + INTERVAL '7' DAY
        AND p.status = 'ACTIVE' AND s.status = 'ACTIVE'
      ORDER BY fs.start_at, fs.flash_sale_id`,
    { userId: userId ?? -1 }
  );
}

export function findById(id) {
  return queryOne(`${SELECT_SALE} ${FROM_SALE} WHERE fs.flash_sale_id = :id`, { id });
}

export function hasPurchased(id, userId) {
  return queryOne(`SELECT 1 AS x FROM flash_sale_purchases WHERE flash_sale_id = :id AND user_id = :userId`, { id, userId });
}

export function findUser(userId) {
  return queryOne(`SELECT full_name, phone FROM users WHERE user_id = :userId`, { userId });
}

// ---------------- Mua 1 suất (các hàm dưới chạy bên trong withTransaction) ----------------

/**
 * Bước 1 — giữ suất bằng UPDATE nguyên tử có điều kiện.
 * Oracle khóa dòng flash_sales khi UPDATE; request đến sau phải chờ, rồi ĐÁNH GIÁ LẠI điều kiện
 * trên phiên bản mới nhất (write consistency / statement restart). Khi sold = quantity -> rowsAffected = 0,
 * nên không bao giờ bán quá số suất. CHECK (sold BETWEEN 0 AND quantity) là lớp bảo vệ cuối.
 */
export async function reserveSlot(conn, id) {
  const r = await exec(conn,
    `UPDATE flash_sales SET sold = sold + 1
      WHERE flash_sale_id = :id
        AND sold < quantity
        AND SYSTIMESTAMP BETWEEN start_at AND end_at`,
    { id });
  return r.rowsAffected;
}

/** Bước 2 — trừ kho sản phẩm (cũng có điều kiện; CHECK stock >= 0 là lớp bảo vệ cuối) */
export async function takeStock(conn, productId) {
  const r = await exec(conn,
    `UPDATE products SET stock = stock - 1, sold_count = sold_count + 1
      WHERE product_id = :productId AND stock >= 1 AND status = 'ACTIVE'`,
    { productId });
  return r.rowsAffected;
}

export async function insertOrder(conn, o) {
  const r = await exec(conn,
    `INSERT INTO orders (buyer_id, shop_id, status, subtotal, discount, shipping_fee, total,
                         receiver_name, receiver_phone, shipping_address, note)
     VALUES (:buyerId, :shopId, 'PENDING', :subtotal, 0, 0, :subtotal,
             :receiverName, :receiverPhone, :shippingAddress, :note)
     RETURNING order_id INTO :orderId`,
    { ...o, orderId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
  return r.outBinds.orderId[0];
}

export function insertOrderItem(conn, { orderId, productId, unitPrice, productName, flashSaleId }) {
  return exec(conn,
    `INSERT INTO order_items (order_id, product_id, quantity, unit_price, product_name, flash_sale_id)
     VALUES (:orderId, :productId, 1, :unitPrice, :productName, :flashSaleId)`,
    { orderId, productId, unitPrice, productName, flashSaleId });
}

export function insertPayment(conn, { orderId, method, amount }) {
  return exec(conn,
    `INSERT INTO payments (order_id, method, amount, status) VALUES (:orderId, :method, :amount, 'PENDING')`,
    { orderId, method, amount });
}

/** PK (flash_sale_id, user_id): cùng 1 người mua lần 2 -> ORA-00001 -> cả transaction ROLLBACK */
export function insertPurchase(conn, { flashSaleId, userId, orderId }) {
  return exec(conn,
    `INSERT INTO flash_sale_purchases (flash_sale_id, user_id, order_id) VALUES (:flashSaleId, :userId, :orderId)`,
    { flashSaleId, userId, orderId });
}

// ---------------- Admin ----------------
export function adminList({ status, offset, limit }) {
  return query(
    `SELECT * FROM (
        ${SELECT_SALE},
               (SELECT COUNT(*) FROM flash_sale_purchases fp WHERE fp.flash_sale_id = fs.flash_sale_id) AS buyer_count,
               fs.sold * fs.sale_price AS revenue
        ${FROM_SALE})
      WHERE (:status IS NULL OR status = :status)
      ORDER BY CASE status WHEN 'RUNNING' THEN 0 WHEN 'UPCOMING' THEN 1 ELSE 2 END, start_at DESC
      OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
    { status: status ?? null, offset, limit }
  );
}

export async function adminCount() {
  const rows = await query(
    `SELECT status, COUNT(*) AS cnt
       FROM (SELECT ${STATUS_SQL} AS status FROM flash_sales fs)
      GROUP BY status`);
  return Object.fromEntries(rows.map((r) => [r.status, r.cnt]));
}

export function findProductForSale(productId) {
  return queryOne(
    `SELECT p.product_id, p.name, p.price, p.stock, p.status, s.status AS shop_status
       FROM products p JOIN shops s ON s.shop_id = p.shop_id
      WHERE p.product_id = :productId`,
    { productId });
}

/** Một sản phẩm không được có 2 đợt flash sale chồng thời gian */
export function findOverlap(productId, startAt, endAt) {
  return queryOne(
    `SELECT flash_sale_id FROM flash_sales
      WHERE product_id = :productId AND start_at < :endAt AND end_at > :startAt
      FETCH FIRST 1 ROWS ONLY`,
    { productId, startAt, endAt });
}

export async function insertFlashSale({ productId, salePrice, quantity, startAt, endAt }) {
  const r = await query(
    `INSERT INTO flash_sales (product_id, sale_price, quantity, sold, start_at, end_at)
     VALUES (:productId, :salePrice, :quantity, 0, :startAt, :endAt)
     RETURNING flash_sale_id INTO :id`,
    { productId, salePrice, quantity, startAt, endAt, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
    { raw: true });
  return r.outBinds.id[0];
}

/** Chỉ xóa được đợt chưa bán suất nào */
export async function deleteFlashSale(id) {
  const r = await query(`DELETE FROM flash_sales WHERE flash_sale_id = :id AND sold = 0`, { id }, { raw: true });
  return r.rowsAffected;
}
