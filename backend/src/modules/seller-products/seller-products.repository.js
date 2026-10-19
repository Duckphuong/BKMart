// F1 (TV1) — sản phẩm của người bán.
// Oracle: PRODUCTS (giá, tồn kho, trạng thái)    MongoDB: product_details (mô tả, thuộc tính, biến thể, ảnh)
import { exec, query, queryOne, oracledb } from "../../db/oracle.js";
import { col } from "../../db/mongo.js";

const SORTS = {
  newest: "p.created_at DESC, p.product_id DESC",
  updated: "p.updated_at DESC, p.product_id DESC",
  bestSelling: "p.sold_count DESC, p.product_id",
  priceAsc: "p.price, p.product_id",
  priceDesc: "p.price DESC, p.product_id",
  stockAsc: "p.stock, p.product_id",
};

/**
 * Danh sách sản phẩm của 1 shop.
 *  - 1 điều kiện:     WHERE p.shop_id = :shopId
 *  - nhiều điều kiện: + status + category + LIKE theo tên + "sắp hết hàng"
 *  - JOIN categories để lấy tên danh mục; COUNT(*) OVER () lấy tổng số dòng trong cùng 1 câu.
 */
export function search({ shopId, status, categoryId, q, lowStock, sort, offset, limit }) {
  return query(
    `SELECT p.product_id, p.name, p.price, p.stock, p.sold_count, p.rating_avg, p.rating_count,
            p.status, p.thumbnail_url, p.created_at, p.updated_at,
            c.category_id, c.name AS category_name,
            COUNT(*) OVER () AS total_count
     FROM products p
     JOIN categories c ON c.category_id = p.category_id
     WHERE p.shop_id = :shopId
       AND (:status IS NULL OR p.status = :status)
       AND (:categoryId IS NULL OR p.category_id = :categoryId)
       AND (:q IS NULL OR UPPER(p.name) LIKE '%' || UPPER(:q) || '%')
       AND (:lowStock = 0 OR p.stock <= 10)
     ORDER BY ${SORTS[sort] ?? SORTS.newest}
     OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
    { shopId, status: status ?? null, categoryId: categoryId ?? null, q: q ?? null, lowStock: lowStock ? 1 : 0, offset, limit }
  );
}

/** Số sản phẩm theo trạng thái + số sắp hết hàng (aggregate) -> hiển thị trên các tab */
export function summary(shopId) {
  return queryOne(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN status = 'HIDDEN' THEN 1 ELSE 0 END) AS hidden,
            SUM(CASE WHEN status = 'BANNED' THEN 1 ELSE 0 END) AS banned,
            SUM(CASE WHEN stock <= 10 THEN 1 ELSE 0 END)       AS low_stock
     FROM products WHERE shop_id = :shopId`,
    { shopId }
  );
}

/** 1 sản phẩm của shop, kèm số dòng đơn hàng / flash sale đang tham chiếu (subquery) để quyết định có được xóa không */
export function findOwned(productId, shopId) {
  return queryOne(
    `SELECT p.product_id, p.shop_id, p.category_id, p.name, p.price, p.stock, p.sold_count,
            p.rating_avg, p.rating_count, p.status, p.thumbnail_url, p.created_at, p.updated_at,
            (SELECT COUNT(*) FROM order_items oi WHERE oi.product_id = p.product_id) AS order_item_count,
            (SELECT COUNT(*) FROM flash_sales f  WHERE f.product_id  = p.product_id) AS flash_sale_count
     FROM products p
     WHERE p.product_id = :productId AND p.shop_id = :shopId`,
    { productId, shopId }
  );
}

/** Danh mục lá = không có danh mục con nào trỏ tới (NOT EXISTS) */
export function isLeafCategory(categoryId) {
  return queryOne(
    `SELECT category_id FROM categories c
     WHERE c.category_id = :categoryId
       AND NOT EXISTS (SELECT 1 FROM categories ch WHERE ch.parent_id = c.category_id)`,
    { categoryId }
  );
}

// ---------- ghi Oracle: các hàm nhận conn, chạy trong transaction ----------
export async function insertProduct(conn, p) {
  const r = await exec(conn,
    `INSERT INTO products (shop_id, category_id, name, price, stock, thumbnail_url)
     VALUES (:shopId, :categoryId, :name, :price, :stock, :thumbnailUrl)
     RETURNING product_id INTO :id`,
    { shopId: p.shopId, categoryId: p.categoryId, name: p.name, price: p.price, stock: p.stock, thumbnailUrl: p.thumbnailUrl,
      id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
  return r.outBinds.id[0];
}

export async function updateProduct(conn, productId, shopId, p) {
  const r = await exec(conn,
    `UPDATE products
     SET category_id = :categoryId, name = :name, price = :price, stock = :stock, thumbnail_url = :thumbnailUrl
     WHERE product_id = :productId AND shop_id = :shopId`,
    { productId, shopId, categoryId: p.categoryId, name: p.name, price: p.price, stock: p.stock, thumbnailUrl: p.thumbnailUrl });
  return r.rowsAffected;
}

export async function deleteProduct(conn, productId, shopId) {
  const r = await exec(conn, `DELETE FROM products WHERE product_id = :productId AND shop_id = :shopId`, { productId, shopId });
  return r.rowsAffected;
}

/** Người bán không được tự mở lại sản phẩm đã bị admin cấm (BANNED) */
export async function updateStatus(productId, shopId, status) {
  const r = await query(
    `UPDATE products SET status = :status
     WHERE product_id = :productId AND shop_id = :shopId AND status <> 'BANNED'`,
    { productId, shopId, status }, { raw: true });
  return r.rowsAffected;
}

// ---------- MongoDB ----------
export const findDetails = (productId) => col("product_details").findOne({ productId }, { projection: { _id: 0 } });
export const upsertDetails = (doc) => col("product_details").replaceOne({ productId: doc.productId }, doc, { upsert: true });
export const deleteDetails = (productId) => col("product_details").deleteOne({ productId });
export const removeFromCarts = (productId) => col("carts").updateMany({ "items.productId": productId }, { $pull: { items: { productId } }, $set: { updatedAt: new Date() } });

export async function productIdsInCategory(categoryId) {
  const rows = await query(`SELECT product_id FROM products WHERE category_id = :categoryId FETCH FIRST 500 ROWS ONLY`, { categoryId });
  return rows.map((r) => r.productId);
}

/**
 * Gợi ý thuộc tính cho form, rút ra từ các sản phẩm CÙNG danh mục trong Mongo.
 * $objectToArray biến { cpu: "i5", ram: "16GB" } thành [{k:"cpu",v:"i5"}, ...] để gom nhóm theo tên thuộc tính.
 * Ví dụ rõ nhất cho "schema linh hoạt": mỗi danh mục tự có bộ thuộc tính riêng mà không cần ALTER TABLE.
 */
export async function attributeSuggestions(productIds) {
  const [attributes, variantOptions] = await Promise.all([
    col("product_details").aggregate([
      { $match: { productId: { $in: productIds } } },
      { $project: { kv: { $objectToArray: "$attributes" } } },
      { $unwind: "$kv" },
      { $group: { _id: "$kv.k", count: { $sum: 1 }, values: { $addToSet: "$kv.v" } } },
      { $sort: { count: -1, _id: 1 } },
      { $limit: 15 },
      { $project: { _id: 0, key: "$_id", count: 1, values: { $slice: ["$values", 8] } } },
    ]).toArray(),
    col("product_details").aggregate([
      { $match: { productId: { $in: productIds } } },
      { $unwind: "$variants" },
      { $project: { kv: { $objectToArray: "$variants.options" } } },
      { $unwind: "$kv" },
      { $group: { _id: "$kv.k", values: { $addToSet: "$kv.v" } } },
      { $project: { _id: 0, key: "$_id", values: { $slice: ["$values", 12] } } },
    ]).toArray(),
  ]);
  return { attributes, variantOptions };
}
