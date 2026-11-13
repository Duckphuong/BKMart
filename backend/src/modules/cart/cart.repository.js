import { col } from "../../db/mongo.js";
import { query, queryOne, oracledb } from "../../db/oracle.js";
import { randomUUID } from "node:crypto";

export const findCart = (userId) => col("carts").findOne(
  { userId },
  { projection: { _id: 0 } }
);

/**
 * Tạo document rỗng đúng một lần; unique index carts.userId bảo đảm 1 document/người.
 * Hai request đầu tiên có thể cùng thấy chưa có cart rồi cùng upsert: request thua
 * unique race nhận 11000. Chỉ coi đây là thành công sau khi xác nhận cart kia đã tồn tại.
 */
export async function ensureCart(userId) {
  try {
    return await col("carts").updateOne(
      { userId },
      { $setOnInsert: { userId, items: [], updatedAt: new Date() } },
      { upsert: true }
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
    const winner = await col("carts").findOne({ userId }, { projection: { _id: 1 } });
    if (!winner) throw err;
    return { acknowledged: true, matchedCount: 1, modifiedCount: 0, upsertedCount: 0, upsertedId: null };
  }
}

/** Chỉ $push khi sản phẩm chưa có trong mảng để không sinh hai dòng cùng productId. */
export const pushItem = (userId, item) => col("carts").updateOne(
  { userId, "items.productId": { $ne: item.productId } },
  { $push: { items: item }, $set: { updatedAt: new Date() } }
);

/**
 * POST cho sản phẩm đã có: tăng nguyên tử và chỉ match khi tổng mới không vượt tồn kho.
 * arrayFilters xác định đúng phần tử trong document giỏ hàng của người dùng.
 */
export const incrementItem = (userId, productId, amount, maxQuantity) => col("carts").updateOne(
  {
    userId,
    items: { $elemMatch: { productId, quantity: { $lte: maxQuantity - amount } } },
  },
  {
    $inc: { "items.$[item].quantity": amount },
    $set: { "items.$[item].selected": true, "items.$[item].revision": randomUUID(), updatedAt: new Date() },
  },
  { arrayFilters: [{ "item.productId": productId }] }
);

/** PATCH quantity/selected bằng $set + arrayFilters trên đúng một document. */
export function setItem(userId, productId, changes) {
  const values = { updatedAt: new Date(), "items.$[item].revision": randomUUID() };
  if (changes.quantity !== undefined) values["items.$[item].quantity"] = changes.quantity;
  if (changes.selected !== undefined) values["items.$[item].selected"] = changes.selected;
  return col("carts").updateOne(
    { userId, "items.productId": productId },
    { $set: values },
    { arrayFilters: [{ "item.productId": productId }] }
  );
}

/** DELETE dùng $pull để bỏ phần tử khỏi mảng items, không xóa document giỏ hàng. */
export const pullItem = (userId, productId) => col("carts").updateOne(
  { userId, "items.productId": productId },
  { $pull: { items: { productId } }, $set: { updatedAt: new Date() } }
);

export function findProduct(productId) {
  return queryOne(
    `SELECT p.product_id, p.shop_id, p.name, p.price, p.stock,
            p.thumbnail_url, p.status AS product_status,
            s.name AS shop_name, s.status AS shop_status
       FROM products p
       JOIN shops s ON s.shop_id = p.shop_id
      WHERE p.product_id = :productId`,
    { productId }
  );
}

/** Lấy snapshot giá/tồn kho/shop từ Oracle cho toàn bộ item bằng một câu SQL. */
export function findProducts(productIds) {
  if (!productIds.length) return Promise.resolve([]);
  return query(
    `SELECT p.product_id, p.shop_id, p.name, p.price, p.stock,
            p.thumbnail_url, p.status AS product_status,
            s.name AS shop_name, s.status AS shop_status
       FROM products p
       JOIN shops s ON s.shop_id = p.shop_id
       JOIN JSON_TABLE(:productIds, '$[*]'
              COLUMNS (product_id NUMBER PATH '$')) wanted
         ON wanted.product_id = p.product_id`,
    { productIds: { val: JSON.stringify(productIds), type: oracledb.CLOB } }
  );
}
