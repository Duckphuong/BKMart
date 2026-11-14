-- =====================================================================
-- Topic 04 · Concurrency control · Oracle — Chuẩn bị bảng thí nghiệm (tiền tố exp_, không đụng dữ liệu app)
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/04-concurrency/oracle/00_setup.sql
-- =====================================================================
SET LINES 200 PAGES 100 FEEDBACK OFF SERVEROUTPUT ON

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN ('EXP_FLASH_ORDERS','EXP_FLASH_STOCK','EXP_FLASH_SLOTS')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' PURGE';
  END LOOP;
END;
/

-- Tồn kho flash sale: 1 dòng / sản phẩm. CHECK được cố tình KHÔNG đặt (stock >= 0)
-- để thấy rõ hiện tượng oversell khi không kiểm soát đồng thời.
CREATE TABLE exp_flash_stock (
  product_id  NUMBER PRIMARY KEY,
  name        VARCHAR2(50),
  stock       NUMBER NOT NULL,
  version     NUMBER DEFAULT 0 NOT NULL      -- dùng cho optimistic locking
);

-- Mỗi lần "bán được" ghi 1 dòng: đếm số dòng để so với số suất ban đầu
CREATE TABLE exp_flash_orders (
  order_id    NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id  NUMBER NOT NULL,
  buyer       VARCHAR2(30) NOT NULL,
  strategy    VARCHAR2(30) NOT NULL,
  created_at  TIMESTAMP DEFAULT SYSTIMESTAMP
);

-- Hàng đợi suất (dùng cho demo SELECT ... FOR UPDATE SKIP LOCKED)
CREATE TABLE exp_flash_slots (
  slot_id     NUMBER PRIMARY KEY,
  product_id  NUMBER NOT NULL,
  taken_by    VARCHAR2(30)
);

INSERT INTO exp_flash_stock (product_id, name, stock) VALUES (1, 'Tai nghe A (flash)', 10);
INSERT INTO exp_flash_stock (product_id, name, stock) VALUES (2, 'Sạc nhanh B (flash)', 10);
INSERT INTO exp_flash_slots (slot_id, product_id) SELECT LEVEL, 1 FROM dual CONNECT BY LEVEL <= 6;
COMMIT;

PROMPT ==== Bang thi nghiem da san sang ====
COLUMN name FORMAT A22
SELECT product_id, name, stock, version FROM exp_flash_stock ORDER BY product_id;

PROMPT
PROMPT Oracle mac dinh READ COMMITTED; SERIALIZABLE bat bang SET TRANSACTION ISOLATION LEVEL SERIALIZABLE
