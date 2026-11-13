-- =====================================================================
-- TV2 (Topic 02 · Indexing -> Ứng dụng F3, F4)
-- Migration: Các index phục vụ tìm kiếm, lọc, sắp xếp sản phẩm (F3)
-- và kiểm tra đơn hàng đủ điều kiện đánh giá (F4).
-- Chạy: docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/oracle/12_search_indexes.sql
-- =====================================================================
WHENEVER SQLERROR EXIT SQL.SQLCODE

-- 1. Composite index theo quy tắc ESR (Equality -> Sort -> Range) cho lọc danh mục + trạng thái + sắp xếp bán chạy + khoảng giá
CREATE INDEX ix_products_cat_status_sold ON products(category_id, status, sold_count DESC, price);

-- 2. Composite index cho lọc trạng thái ACTIVE + sắp xếp/lọc theo giá
CREATE INDEX ix_products_status_price    ON products(status, price, product_id);

-- 3. Composite index cho lọc trạng thái ACTIVE + sắp xếp mới nhất (created_at DESC)
CREATE INDEX ix_products_status_created  ON products(status, created_at DESC, product_id DESC);

-- 4. Function-based index cho tìm kiếm tên sản phẩm không phân biệt hoa thường
CREATE INDEX ix_products_upper_name      ON products(UPPER(name));

-- 5. Composite index kiểm tra nhanh người mua có đơn DELIVERED chứa sản phẩm (F4 review) & lọc đơn mua (F7)
CREATE INDEX ix_orders_buyer_status      ON orders(buyer_id, status, order_id);

PROMPT >> 12_search_indexes.sql: tao index tim kiem F3/F4 xong
