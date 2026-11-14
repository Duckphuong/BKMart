// F9 · Thống kê (TV4) — các truy vấn tổng hợp trên Oracle.
// Loại query: (f) JOIN, (g) SUBQUERY (vô hướng / NOT EXISTS / bảng dẫn xuất), (h) AGGREGATE (SUM, COUNT, AVG, GROUP BY).
// shopId = null -> toàn sàn (admin); có shopId -> chỉ shop đó (seller).
// "Doanh thu" = tổng tiền các đơn KHÔNG bị hủy (GMV); đơn đã giao tính riêng ở cột deliveredRevenue.
import { query, queryOne } from "../../db/oracle.js";

/** (h) Doanh thu theo tháng: SUM ... GROUP BY TRUNC(created_at, 'MM') */
export function revenueByMonth({ shopId, from, to }) {
  return query(
    `SELECT TO_CHAR(TRUNC(o.created_at, 'MM'), 'YYYY-MM')                    AS month,
            COUNT(*)                                                       AS order_count,
            SUM(o.total)                                                   AS revenue,
            SUM(CASE WHEN o.status = 'DELIVERED' THEN o.total ELSE 0 END)  AS delivered_revenue
       FROM orders o
      WHERE o.status <> 'CANCELLED'
        AND (:shopId IS NULL OR o.shop_id = :shopId)
        AND o.created_at >= :fromDate AND o.created_at < :toDate
      GROUP BY TRUNC(o.created_at, 'MM')
      ORDER BY TRUNC(o.created_at, 'MM')`,
    { shopId: shopId ?? null, fromDate: from, toDate: to }
  );
}

/**
 * (g) Subquery: sản phẩm có lượng bán > lượng bán trung bình của mỗi sản phẩm (trong phạm vi shop / toàn sàn).
 * Bảng dẫn xuất `x` gom số lượng theo sản phẩm; subquery vô hướng ở WHERE tính mức trung bình.
 */
export function topProductsAboveAverage({ shopId, limit }) {
  return query(
    `WITH sales AS (
        SELECT oi.product_id, SUM(oi.quantity) AS qty, SUM(oi.quantity * oi.unit_price) AS revenue
          FROM order_items oi
          JOIN orders o ON o.order_id = oi.order_id
         WHERE o.status <> 'CANCELLED'
           AND (:shopId IS NULL OR o.shop_id = :shopId)
         GROUP BY oi.product_id)
     SELECT p.product_id, p.name, p.thumbnail_url, p.price, p.stock, s.shop_id, s.name AS shop_name,
            x.qty AS sold_qty, x.revenue,
            (SELECT ROUND(AVG(qty), 1) FROM sales) AS avg_qty
       FROM sales x
       JOIN products p ON p.product_id = x.product_id
       JOIN shops s    ON s.shop_id = p.shop_id
      WHERE x.qty > (SELECT AVG(qty) FROM sales)
      ORDER BY x.qty DESC, x.revenue DESC
      FETCH FIRST :limit ROWS ONLY`,
    { shopId: shopId ?? null, limit }
  );
}

/** (f) + (h) Doanh thu theo shop: JOIN shops - users - orders, GROUP BY */
export function topShops({ from, to, limit }) {
  return query(
    `SELECT s.shop_id, s.name, u.full_name AS owner_name, s.status,
            COUNT(o.order_id)                AS order_count,
            NVL(SUM(o.total), 0)             AS revenue,
            NVL(ROUND(AVG(o.total)), 0)      AS avg_order_value
       FROM shops s
       JOIN users u  ON u.user_id = s.owner_id
       JOIN orders o ON o.shop_id = s.shop_id
      WHERE o.status <> 'CANCELLED'
        AND o.created_at >= :fromDate AND o.created_at < :toDate
      GROUP BY s.shop_id, s.name, u.full_name, s.status
      ORDER BY revenue DESC
      FETCH FIRST :limit ROWS ONLY`,
    { fromDate: from, toDate: to, limit }
  );
}

/** (g) NOT EXISTS: người mua chưa từng đặt đơn nào. COUNT(*) OVER () để phân trang 1 lần truy vấn. */
export function inactiveBuyers({ offset, limit }) {
  return query(
    `SELECT u.user_id, u.full_name, u.email, u.phone, u.created_at, COUNT(*) OVER () AS total_count
       FROM users u
      WHERE u.role = 'BUYER'
        AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.buyer_id = u.user_id)
      ORDER BY u.created_at DESC
      OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
    { offset, limit }
  );
}

/** Đơn theo trạng thái (h) — dùng cho cả admin và seller */
export function ordersByStatus(shopId) {
  return query(
    `SELECT status, COUNT(*) AS cnt FROM orders
      WHERE (:shopId IS NULL OR shop_id = :shopId)
      GROUP BY status`,
    { shopId: shopId ?? null }
  );
}

/** Thẻ số liệu nhanh toàn sàn: mỗi chỉ số là 1 subquery vô hướng trong 1 câu SELECT */
export function adminSummary() {
  return queryOne(
    `SELECT
       (SELECT COUNT(*) FROM orders WHERE created_at >= TRUNC(SYSDATE))                                AS orders_today,
       (SELECT NVL(SUM(total), 0) FROM orders
         WHERE status <> 'CANCELLED' AND created_at >= TRUNC(SYSDATE, 'MM'))                          AS gmv_month,
       (SELECT NVL(SUM(total), 0) FROM orders
         WHERE status <> 'CANCELLED' AND created_at >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -1)
           AND created_at < TRUNC(SYSDATE, 'MM'))                                                      AS gmv_last_month,
       (SELECT COUNT(*) FROM shops WHERE status = 'ACTIVE')                                            AS active_shops,
       (SELECT COUNT(*) FROM shops)                                                                    AS total_shops,
       (SELECT COUNT(*) FROM users WHERE created_at >= SYSDATE - 30)                                   AS new_users_30d,
       (SELECT COUNT(*) FROM users)                                                                    AS total_users,
       (SELECT COUNT(*) FROM products WHERE status = 'ACTIVE')                                         AS active_products,
       (SELECT COUNT(*) FROM orders WHERE status = 'PENDING')                                          AS pending_orders,
       (SELECT COUNT(*) FROM flash_sales WHERE SYSTIMESTAMP BETWEEN start_at AND end_at)               AS running_flash_sales
     FROM dual`
  );
}

export function shopSummary(shopId) {
  return queryOne(
    `SELECT
       (SELECT COUNT(*) FROM orders WHERE shop_id = :shopId AND status = 'PENDING')                    AS pending_orders,
       (SELECT COUNT(*) FROM orders WHERE shop_id = :shopId AND status IN ('CONFIRMED','SHIPPING'))    AS processing_orders,
       (SELECT NVL(SUM(total), 0) FROM orders
         WHERE shop_id = :shopId AND status <> 'CANCELLED' AND created_at >= TRUNC(SYSDATE, 'MM'))     AS revenue_month,
       (SELECT NVL(SUM(total), 0) FROM orders
         WHERE shop_id = :shopId AND status <> 'CANCELLED'
           AND created_at >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -1) AND created_at < TRUNC(SYSDATE, 'MM')) AS revenue_last_month,
       (SELECT COUNT(*) FROM orders WHERE shop_id = :shopId AND created_at >= TRUNC(SYSDATE, 'MM'))     AS orders_month,
       (SELECT COUNT(*) FROM products WHERE shop_id = :shopId AND status = 'ACTIVE')                    AS active_products,
       (SELECT COUNT(*) FROM products WHERE shop_id = :shopId AND status = 'ACTIVE' AND stock <= :lowStock) AS low_stock_products,
       (SELECT NVL(ROUND(AVG(NULLIF(rating_avg, 0)), 1), 0) FROM products WHERE shop_id = :shopId)        AS avg_rating
     FROM dual`,
    { shopId, lowStock: LOW_STOCK }
  );
}

export const LOW_STOCK = 10;

export function lowStockProducts(shopId, limit = 5) {
  return query(
    `SELECT product_id, name, stock, sold_count FROM products
      WHERE shop_id = :shopId AND status = 'ACTIVE' AND stock <= :lowStock
      ORDER BY stock, sold_count DESC
      FETCH FIRST :limit ROWS ONLY`,
    { shopId, lowStock: LOW_STOCK, limit }
  );
}
