-- =====================================================================
-- BKMart — Oracle schema (dữ liệu giao dịch)
-- Chạy:  docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/oracle/01_schema.sql
-- Ghi chú: chỉ tạo PK/UNIQUE/FK/CHECK. Index phục vụ tìm kiếm do TV2 thiết kế (topic 02).
-- =====================================================================
SET DEFINE OFF
WHENEVER SQLERROR EXIT SQL.SQLCODE

-- ---------- Người dùng ----------
CREATE TABLE users (
  user_id        NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email          VARCHAR2(120)  NOT NULL,
  password_hash  VARCHAR2(100)  NOT NULL,
  full_name      VARCHAR2(100)  NOT NULL,
  phone          VARCHAR2(15),
  role           VARCHAR2(10)   DEFAULT 'BUYER'  NOT NULL,
  status         VARCHAR2(10)   DEFAULT 'ACTIVE' NOT NULL,
  created_at     TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
  CONSTRAINT uq_users_email  UNIQUE (email),
  CONSTRAINT ck_users_role   CHECK (role   IN ('BUYER','SELLER','ADMIN')),
  CONSTRAINT ck_users_status CHECK (status IN ('ACTIVE','LOCKED'))
);

-- ---------- Shop (mỗi người bán có 1 shop) ----------
CREATE TABLE shops (
  shop_id      NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id     NUMBER         NOT NULL,
  name         VARCHAR2(100)  NOT NULL,
  description  VARCHAR2(1000),
  address      VARCHAR2(255),
  status       VARCHAR2(10)   DEFAULT 'ACTIVE' NOT NULL,
  created_at   TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
  CONSTRAINT fk_shops_owner  FOREIGN KEY (owner_id) REFERENCES users(user_id),
  CONSTRAINT uq_shops_owner  UNIQUE (owner_id),
  CONSTRAINT uq_shops_name   UNIQUE (name),
  CONSTRAINT ck_shops_status CHECK (status IN ('ACTIVE','LOCKED'))
);

-- ---------- Danh mục dạng cây ----------
CREATE TABLE categories (
  category_id  NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id    NUMBER,
  name         VARCHAR2(100) NOT NULL,
  slug         VARCHAR2(120) NOT NULL,
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES categories(category_id),
  CONSTRAINT uq_categories_slug   UNIQUE (slug)
);

-- ---------- Sản phẩm (phần cốt lõi; thuộc tính linh hoạt nằm ở Mongo.product_details) ----------
CREATE TABLE products (
  product_id    NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shop_id       NUMBER         NOT NULL,
  category_id   NUMBER         NOT NULL,
  name          VARCHAR2(200)  NOT NULL,
  price         NUMBER(12,0)   NOT NULL,          -- VND, không có phần lẻ
  stock         NUMBER(10,0)   DEFAULT 0 NOT NULL,
  sold_count    NUMBER(10,0)   DEFAULT 0 NOT NULL,
  rating_avg    NUMBER(2,1)    DEFAULT 0 NOT NULL, -- cache từ Mongo.reviews
  rating_count  NUMBER(10,0)   DEFAULT 0 NOT NULL,
  thumbnail_url VARCHAR2(500),
  status        VARCHAR2(10)   DEFAULT 'ACTIVE' NOT NULL,
  created_at    TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
  updated_at    TIMESTAMP      DEFAULT SYSTIMESTAMP NOT NULL,
  CONSTRAINT fk_products_shop     FOREIGN KEY (shop_id)     REFERENCES shops(shop_id),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(category_id),
  CONSTRAINT ck_products_price    CHECK (price > 0),
  CONSTRAINT ck_products_stock    CHECK (stock >= 0),          -- chặn bán âm kho (topic 03, 04)
  CONSTRAINT ck_products_sold     CHECK (sold_count >= 0),
  CONSTRAINT ck_products_rating   CHECK (rating_avg BETWEEN 0 AND 5),
  CONSTRAINT ck_products_status   CHECK (status IN ('ACTIVE','HIDDEN','BANNED'))
);

-- ---------- Voucher (shop_id NULL = voucher toàn sàn) ----------
CREATE TABLE vouchers (
  voucher_id       NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code             VARCHAR2(30)  NOT NULL,
  shop_id          NUMBER,
  discount_type    VARCHAR2(10)  NOT NULL,
  discount_value   NUMBER(12,0)  NOT NULL,
  min_order_value  NUMBER(12,0)  DEFAULT 0 NOT NULL,
  max_discount     NUMBER(12,0),
  quantity         NUMBER(10,0)  NOT NULL,
  used_count       NUMBER(10,0)  DEFAULT 0 NOT NULL,
  start_at         TIMESTAMP     NOT NULL,
  end_at           TIMESTAMP     NOT NULL,
  CONSTRAINT fk_vouchers_shop  FOREIGN KEY (shop_id) REFERENCES shops(shop_id),
  CONSTRAINT uq_vouchers_code  UNIQUE (code),
  CONSTRAINT ck_vouchers_type  CHECK (discount_type IN ('PERCENT','FIXED')),
  CONSTRAINT ck_vouchers_value CHECK (discount_value > 0 AND (discount_type <> 'PERCENT' OR discount_value <= 100)),
  CONSTRAINT ck_vouchers_used  CHECK (used_count BETWEEN 0 AND quantity),
  CONSTRAINT ck_vouchers_time  CHECK (end_at > start_at)
);

-- ---------- Đơn hàng (1 checkout có thể tách thành nhiều đơn, mỗi đơn thuộc 1 shop) ----------
CREATE TABLE orders (
  order_id          NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  buyer_id          NUMBER        NOT NULL,
  shop_id           NUMBER        NOT NULL,
  voucher_id        NUMBER,
  status            VARCHAR2(12)  DEFAULT 'PENDING' NOT NULL,
  subtotal          NUMBER(14,0)  NOT NULL,
  discount          NUMBER(14,0)  DEFAULT 0 NOT NULL,
  shipping_fee      NUMBER(12,0)  DEFAULT 0 NOT NULL,
  total             NUMBER(14,0)  NOT NULL,
  receiver_name     VARCHAR2(100) NOT NULL,
  receiver_phone    VARCHAR2(15)  NOT NULL,
  shipping_address  VARCHAR2(300) NOT NULL,
  note              VARCHAR2(500),
  created_at        TIMESTAMP     DEFAULT SYSTIMESTAMP NOT NULL,
  updated_at        TIMESTAMP     DEFAULT SYSTIMESTAMP NOT NULL,
  CONSTRAINT fk_orders_buyer   FOREIGN KEY (buyer_id)   REFERENCES users(user_id),
  CONSTRAINT fk_orders_shop    FOREIGN KEY (shop_id)    REFERENCES shops(shop_id),
  CONSTRAINT fk_orders_voucher FOREIGN KEY (voucher_id) REFERENCES vouchers(voucher_id),
  CONSTRAINT ck_orders_status  CHECK (status IN ('PENDING','CONFIRMED','SHIPPING','DELIVERED','CANCELLED')),
  CONSTRAINT ck_orders_money   CHECK (subtotal >= 0 AND discount >= 0 AND shipping_fee >= 0
                                      AND total = subtotal - discount + shipping_fee AND total >= 0)
);

-- ---------- Flash sale ----------
CREATE TABLE flash_sales (
  flash_sale_id  NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id     NUMBER        NOT NULL,
  sale_price     NUMBER(12,0)  NOT NULL,
  quantity       NUMBER(10,0)  NOT NULL,
  sold           NUMBER(10,0)  DEFAULT 0 NOT NULL,
  start_at       TIMESTAMP     NOT NULL,
  end_at         TIMESTAMP     NOT NULL,
  CONSTRAINT fk_flash_product FOREIGN KEY (product_id) REFERENCES products(product_id),
  CONSTRAINT ck_flash_price   CHECK (sale_price > 0),
  CONSTRAINT ck_flash_sold    CHECK (sold BETWEEN 0 AND quantity),   -- chặn oversell (topic 04)
  CONSTRAINT ck_flash_time    CHECK (end_at > start_at)
);

-- ---------- Chi tiết đơn hàng ----------
CREATE TABLE order_items (
  order_id       NUMBER        NOT NULL,
  product_id     NUMBER        NOT NULL,
  quantity       NUMBER(6,0)   NOT NULL,
  unit_price     NUMBER(12,0)  NOT NULL,  -- giá tại thời điểm mua
  product_name   VARCHAR2(200) NOT NULL,  -- lưu lại tên lúc mua (sản phẩm có thể đổi tên)
  flash_sale_id  NUMBER,
  CONSTRAINT pk_order_items         PRIMARY KEY (order_id, product_id),
  CONSTRAINT fk_order_items_order   FOREIGN KEY (order_id)      REFERENCES orders(order_id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id)    REFERENCES products(product_id),
  CONSTRAINT fk_order_items_flash   FOREIGN KEY (flash_sale_id) REFERENCES flash_sales(flash_sale_id),
  CONSTRAINT ck_order_items_qty     CHECK (quantity > 0),
  CONSTRAINT ck_order_items_price   CHECK (unit_price > 0)
);

-- Mỗi người chỉ được mua 1 suất trong mỗi đợt flash sale
CREATE TABLE flash_sale_purchases (
  flash_sale_id  NUMBER    NOT NULL,
  user_id        NUMBER    NOT NULL,
  order_id       NUMBER    NOT NULL,
  purchased_at   TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
  CONSTRAINT pk_flash_purchases PRIMARY KEY (flash_sale_id, user_id),
  CONSTRAINT fk_fsp_flash FOREIGN KEY (flash_sale_id) REFERENCES flash_sales(flash_sale_id),
  CONSTRAINT fk_fsp_user  FOREIGN KEY (user_id)       REFERENCES users(user_id),
  CONSTRAINT fk_fsp_order FOREIGN KEY (order_id)      REFERENCES orders(order_id)
);

-- ---------- Thanh toán (1-1 với đơn hàng) ----------
CREATE TABLE payments (
  payment_id  NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id    NUMBER        NOT NULL,
  method      VARCHAR2(10)  NOT NULL,
  amount      NUMBER(14,0)  NOT NULL,
  status      VARCHAR2(10)  DEFAULT 'PENDING' NOT NULL,
  paid_at     TIMESTAMP,
  CONSTRAINT fk_payments_order  FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE CASCADE,
  CONSTRAINT uq_payments_order  UNIQUE (order_id),
  CONSTRAINT ck_payments_method CHECK (method IN ('COD','BANK','EWALLET')),
  CONSTRAINT ck_payments_status CHECK (status IN ('PENDING','PAID','FAILED','REFUNDED')),
  CONSTRAINT ck_payments_amount CHECK (amount >= 0)
);

-- ---------- Tự cập nhật updated_at ----------
CREATE OR REPLACE TRIGGER trg_products_updated
BEFORE UPDATE ON products FOR EACH ROW
BEGIN :NEW.updated_at := SYSTIMESTAMP; END;
/
CREATE OR REPLACE TRIGGER trg_orders_updated
BEFORE UPDATE ON orders FOR EACH ROW
BEGIN :NEW.updated_at := SYSTIMESTAMP; END;
/

PROMPT >> 01_schema.sql: tao bang xong
