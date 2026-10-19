// MODULE MẪU — các thành viên khác làm module mới theo đúng cấu trúc này:
//   *.routes.js -> *.controller.js -> *.service.js -> *.repository.js (+ *.schema.js để validate)
import { query, queryOne, oracledb } from "../../db/oracle.js";

/**
 * Toàn bộ cây danh mục bằng truy vấn phân cấp CONNECT BY của Oracle.
 * LEVEL = độ sâu; ORDER SIBLINGS BY giữ đúng thứ tự cha -> con.
 * Kèm số sản phẩm đang bán trong từng danh mục (subquery tương quan).
 */
export function findTree() {
  return query(
    `SELECT c.category_id, c.parent_id, c.name, c.slug, LEVEL AS depth,
            (SELECT COUNT(*) FROM products p
              WHERE p.category_id = c.category_id AND p.status = 'ACTIVE') AS product_count
     FROM categories c
     START WITH c.parent_id IS NULL
     CONNECT BY PRIOR c.category_id = c.parent_id
     ORDER SIBLINGS BY c.category_id`
  );
}

export function findBySlug(slug) {
  return queryOne(
    `SELECT category_id, parent_id, name, slug FROM categories WHERE slug = :slug`,
    { slug }
  );
}

export function findById(categoryId) {
  return queryOne(
    `SELECT category_id, parent_id, name, slug FROM categories WHERE category_id = :categoryId`,
    { categoryId }
  );
}

/** Số danh mục con và số sản phẩm đang dùng danh mục: dùng để chặn xóa (subquery vô hướng). */
export function countUsage(categoryId) {
  return queryOne(
    `SELECT (SELECT COUNT(*) FROM categories WHERE parent_id = :categoryId)   AS child_count,
            (SELECT COUNT(*) FROM products   WHERE category_id = :categoryId) AS product_count
     FROM dual`,
    { categoryId }
  );
}

export async function insert({ name, slug, parentId }) {
  const r = await query(
    `INSERT INTO categories (name, slug, parent_id) VALUES (:name, :slug, :parentId)
     RETURNING category_id INTO :id`,
    { name, slug, parentId: parentId ?? null, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
    { raw: true }
  );
  return r.outBinds.id[0];
}

export async function update(categoryId, { name, slug, parentId }) {
  const r = await query(
    `UPDATE categories SET name = :name, slug = :slug, parent_id = :parentId WHERE category_id = :categoryId`,
    { categoryId, name, slug, parentId: parentId ?? null },
    { raw: true }
  );
  return r.rowsAffected;
}

export async function remove(categoryId) {
  const r = await query(`DELETE FROM categories WHERE category_id = :categoryId`, { categoryId }, { raw: true });
  return r.rowsAffected;
}

/** Đường dẫn từ gốc tới danh mục (breadcrumb): đi ngược lên cha. */
export function findAncestors(categoryId) {
  return query(
    `SELECT category_id, name, slug, LEVEL AS lvl
     FROM categories
     START WITH category_id = :categoryId
     CONNECT BY PRIOR parent_id = category_id
     ORDER BY lvl DESC`,
    { categoryId }
  );
}
