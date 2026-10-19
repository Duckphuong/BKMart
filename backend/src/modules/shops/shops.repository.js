import { exec, query, queryOne, oracledb } from "../../db/oracle.js";

export function findById(shopId) {
  return queryOne(`SELECT shop_id, owner_id, name, description, address, status, created_at FROM shops WHERE shop_id = :shopId`, { shopId });
}

export function findByName(name) {
  return queryOne(`SELECT shop_id FROM shops WHERE UPPER(name) = UPPER(:name)`, { name });
}

// ---- Các hàm nhận conn: chạy BÊN TRONG transaction mở shop ----
export async function insertShop(conn, { ownerId, name, description, address }) {
  const r = await exec(conn,
    `INSERT INTO shops (owner_id, name, description, address) VALUES (:ownerId, :name, :description, :address)
     RETURNING shop_id INTO :id`,
    { ownerId, name, description: description ?? null, address: address ?? null, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
  return r.outBinds.id[0];
}

/** Chỉ đổi khi user đang là BUYER và đang ACTIVE: điều kiện nằm ngay trong WHERE */
export async function promoteToSeller(conn, userId) {
  const r = await exec(conn, `UPDATE users SET role = 'SELLER' WHERE user_id = :userId AND role = 'BUYER' AND status = 'ACTIVE'`, { userId });
  return r.rowsAffected;
}

// ---- Admin: danh sách shop kèm số liệu (JOIN + GROUP BY + phân trang) ----
const SORTS = {
  newest: "s.created_at DESC",
  revenue: "revenue DESC, s.shop_id",
  orders: "order_count DESC, s.shop_id",
  products: "product_count DESC, s.shop_id",
  name: "s.name",
};

export function searchShops({ status, q, sort, offset, limit }) {
  return query(
    `SELECT s.shop_id, s.name, s.address, s.status, s.created_at,
            u.user_id AS owner_id, u.full_name AS owner_name, u.email AS owner_email,
            NVL(p.product_count, 0) AS product_count,
            NVL(o.order_count, 0)   AS order_count,
            NVL(o.revenue, 0)       AS revenue,
            COUNT(*) OVER ()        AS total_count
     FROM shops s
     JOIN users u ON u.user_id = s.owner_id
     LEFT JOIN (SELECT shop_id, COUNT(*) AS product_count FROM products GROUP BY shop_id) p
            ON p.shop_id = s.shop_id
     LEFT JOIN (SELECT shop_id, COUNT(*) AS order_count,
                       SUM(CASE WHEN status = 'DELIVERED' THEN total ELSE 0 END) AS revenue
                FROM orders GROUP BY shop_id) o
            ON o.shop_id = s.shop_id
     WHERE (:status IS NULL OR s.status = :status)
       AND (:q IS NULL OR UPPER(s.name) LIKE '%' || UPPER(:q) || '%' OR UPPER(u.email) LIKE '%' || UPPER(:q) || '%')
     ORDER BY ${SORTS[sort] ?? SORTS.newest}
     OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
    { status: status ?? null, q: q ?? null, offset, limit }
  );
}

export function countByStatus() {
  return query(`SELECT status, COUNT(*) AS cnt FROM shops GROUP BY status`);
}

export async function updateStatus(shopId, status) {
  const r = await query(`UPDATE shops SET status = :status WHERE shop_id = :shopId`, { shopId, status }, { raw: true });
  return r.rowsAffected;
}
