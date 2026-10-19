// MODULE MẪU — các thành viên khác làm module mới theo đúng cấu trúc này:
//   *.routes.js -> *.controller.js -> *.service.js -> *.repository.js (+ *.schema.js để validate)
import { query, queryOne } from "../../db/oracle.js";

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
