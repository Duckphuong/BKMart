-- =====================================================================
-- Index nền: chỉ index cho các cột khóa ngoại.
-- Oracle KHÔNG tự tạo index cho FK. Nếu thiếu, khi xóa/sửa khóa ở bảng cha,
-- Oracle phải khóa cả bảng con (table lock) -> ảnh hưởng concurrency (topic 04).
--
-- Index phục vụ tìm kiếm/lọc/sắp xếp (tên, giá, rating, ...) KHÔNG đặt ở đây:
-- TV2 tự thiết kế và đo trước/sau trong topics/02-indexing.
-- =====================================================================
WHENEVER SQLERROR EXIT SQL.SQLCODE

CREATE INDEX ix_products_shop      ON products(shop_id);
CREATE INDEX ix_products_category  ON products(category_id);
CREATE INDEX ix_categories_parent  ON categories(parent_id);
CREATE INDEX ix_vouchers_shop      ON vouchers(shop_id);
CREATE INDEX ix_orders_buyer       ON orders(buyer_id);
CREATE INDEX ix_orders_shop        ON orders(shop_id);
CREATE INDEX ix_orders_voucher     ON orders(voucher_id);
CREATE INDEX ix_order_items_prod   ON order_items(product_id);
CREATE INDEX ix_order_items_flash  ON order_items(flash_sale_id);
CREATE INDEX ix_flash_product      ON flash_sales(product_id);
CREATE INDEX ix_fsp_user           ON flash_sale_purchases(user_id);
CREATE INDEX ix_fsp_order          ON flash_sale_purchases(order_id);

PROMPT >> 02_base_indexes.sql: tao index FK xong
