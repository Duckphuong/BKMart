-- =====================================================================
-- Topic 02 · Indexing · Oracle — Thí nghiệm 1: B-Tree, Function-based,
-- Composite Index (Quy tắc ESR), Covering Index & Invisible Index
-- Cùng 100.000 sản phẩm và công thức sinh dữ liệu với mongo/01_btree_and_esr.js.
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/02-indexing/oracle/01_btree_and_esr.sql
-- =====================================================================
SET LINES 220 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF TIMING OFF SQLBLANKLINES ON
DEFINE N = 100000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name = 'EXP_IDX_PRODUCTS') LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/

-- Thủ tục đo: chạy 1 lần làm nóng cache, sau đó chạy 5 lần và in trung bình (ms)
CREATE OR REPLACE PROCEDURE exp_idx_bench(p_label VARCHAR2, p_sql VARCHAR2, p_runs PLS_INTEGER DEFAULT 5) AS
  t0 TIMESTAMP; n NUMBER; total NUMBER := 0; d INTERVAL DAY TO SECOND;
BEGIN
  EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM (' || p_sql || ')' INTO n;
  FOR i IN 1 .. p_runs LOOP
    t0 := SYSTIMESTAMP;
    EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM (' || p_sql || ')' INTO n;
    d := SYSTIMESTAMP - t0;
    total := total + (EXTRACT(MINUTE FROM d) * 60 + EXTRACT(SECOND FROM d)) * 1000;
  END LOOP;
  DBMS_OUTPUT.PUT_LINE(RPAD(p_label, 54) || ' rows=' || LPAD(n, 7) || '   avg=' || LPAD(TO_CHAR(total / p_runs, 'FM99990.00'), 9) || ' ms');
END;
/

PROMPT
PROMPT ==== 1.1 Tao bang EXP_IDX_PRODUCTS (&N dong, chi co PK) ====
CREATE TABLE exp_idx_products (
  product_id  NUMBER PRIMARY KEY,
  shop_id     NUMBER        NOT NULL,
  category_id NUMBER        NOT NULL,
  name        VARCHAR2(150) NOT NULL,
  price       NUMBER(12,0)  NOT NULL,
  stock       NUMBER(10,0)  NOT NULL,
  sold_count  NUMBER(10,0)  NOT NULL,
  rating_avg  NUMBER(2,1)   NOT NULL,
  status      VARCHAR2(10)  NOT NULL,
  created_at  TIMESTAMP     NOT NULL
);

INSERT /*+ APPEND */ INTO exp_idx_products
SELECT LEVEL AS product_id,
       1 + MOD(LEVEL, 200) AS shop_id,
       1 + MOD(LEVEL * 17, 25) AS category_id,
       CASE MOD(LEVEL, 8)
         WHEN 0 THEN 'Laptop Gaming Asus ROG '
         WHEN 1 THEN 'Ao Thun Cotton Coolmate '
         WHEN 2 THEN 'Dien Thoai Samsung Galaxy '
         WHEN 3 THEN 'Tai Nghe Bluetooth Sony '
         WHEN 4 THEN 'Ban Phim Co Akko '
         WHEN 5 THEN 'Chuot Khong Day Logitech '
         WHEN 6 THEN 'Giay Chay Bo Nike Air '
         ELSE        'Balo Chong Nuoc Mikkor '
       END || LEVEL AS name,
       50000 + MOD(LEVEL * 7919, 2000) * 10000 AS price,
       MOD(LEVEL * 31, 150) AS stock,
       MOD(LEVEL * 101, 5000) AS sold_count,
       ROUND(3.0 + MOD(LEVEL, 21) / 10, 1) AS rating_avg,
       CASE
         WHEN MOD(LEVEL, 20) = 0 THEN 'BANNED'
         WHEN MOD(LEVEL, 10) = 1 THEN 'HIDDEN'
         ELSE 'ACTIVE'
       END AS status,
       TIMESTAMP '2026-01-01 00:00:00' + NUMTODSINTERVAL(MOD(LEVEL, 300), 'DAY') AS created_at
FROM dual CONNECT BY LEVEL <= &N;
COMMIT;

EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_IDX_PRODUCTS', cascade => TRUE);

PROMPT
PROMPT ==== 1.2 Q1: Tim san pham theo ten khong phan biet hoa thuong (Function-Based Index) ====
-- Truy vấn dùng UPPER(name) LIKE 'LAPTOP GAMING ASUS ROG 88%' (14 sản phẩm khớp trong 100.000 dòng)
EXEC exp_idx_bench('Q1 [Chua co index] UPPER(name) LIKE prefix', q'[SELECT product_id, name, price FROM exp_idx_products WHERE UPPER(name) LIKE 'LAPTOP GAMING ASUS ROG 88%']');

EXPLAIN PLAN FOR
SELECT product_id, name, price FROM exp_idx_products WHERE UPPER(name) LIKE 'LAPTOP GAMING ASUS ROG 88%';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST +BYTES'));

-- Lưu ý: B-Tree thường trên cột (name) KHÔNG dùng được khi câu SQL bọc hàm UPPER(name)
CREATE INDEX ix_exp_name_normal ON exp_idx_products(name);
EXEC DBMS_STATS.GATHER_INDEX_STATS(USER, 'IX_EXP_NAME_NORMAL');
EXEC exp_idx_bench('Q1 [B-Tree thuong tren name] van FULL SCAN', q'[SELECT product_id, name, price FROM exp_idx_products WHERE UPPER(name) LIKE 'LAPTOP GAMING ASUS ROG 88%']');
DROP INDEX ix_exp_name_normal;

-- Tạo Function-Based Index trên biểu thức UPPER(name)
CREATE INDEX ix_exp_upper_name ON exp_idx_products(UPPER(name));
EXEC DBMS_STATS.GATHER_INDEX_STATS(USER, 'IX_EXP_UPPER_NAME');
EXEC exp_idx_bench('Q1 [Function-Based Index UPPER(name)]', q'[SELECT product_id, name, price FROM exp_idx_products WHERE UPPER(name) LIKE 'LAPTOP GAMING ASUS ROG 88%']');

EXPLAIN PLAN FOR
SELECT product_id, name, price FROM exp_idx_products WHERE UPPER(name) LIKE 'LAPTOP GAMING ASUS ROG 88%';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST +BYTES'));

PROMPT
PROMPT ==== 1.3 Q2: Loc Danh muc + Trang thai + Khoang gia + Sap xep Ban chay (Quy tac ESR) ====
-- Truy vấn F3 điển hình: category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000 ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY
EXEC exp_idx_bench('Q2 [0. Chua co index] FULL SCAN + SORT', q'[SELECT product_id, name, price, sold_count FROM exp_idx_products WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000 ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY]');

EXPLAIN PLAN FOR
SELECT product_id, name, price, sold_count FROM exp_idx_products
WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000
ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY;
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));

-- Thiết kế sai thứ tự (Equality -> Range -> Sort): đặt cột khoảng giá (price) trước cột sắp xếp (sold_count)
CREATE INDEX ix_exp_wrong_order ON exp_idx_products(category_id, status, price, sold_count DESC);
EXEC DBMS_STATS.GATHER_INDEX_STATS(USER, 'IX_EXP_WRONG_ORDER');
EXEC exp_idx_bench('Q2 [1. Sai thu tu E-R-S] van phai SORT', q'[SELECT /*+ INDEX(exp_idx_products ix_exp_wrong_order) */ product_id, name, price, sold_count FROM exp_idx_products WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000 ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY]');

EXPLAIN PLAN FOR
SELECT /*+ INDEX(exp_idx_products ix_exp_wrong_order) */ product_id, name, price, sold_count FROM exp_idx_products
WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000
ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY;
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));
DROP INDEX ix_exp_wrong_order;

-- Thiết kế đúng quy tắc ESR (Equality -> Sort -> Range): (category_id, status, sold_count DESC, price)
CREATE INDEX ix_exp_esr ON exp_idx_products(category_id, status, sold_count DESC, price);
EXEC DBMS_STATS.GATHER_INDEX_STATS(USER, 'IX_EXP_ESR');
EXEC exp_idx_bench('Q2 [2. Dung ESR (cat,status,sold DESC,price)]', q'[SELECT product_id, name, price, sold_count FROM exp_idx_products WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000 ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY]');

EXPLAIN PLAN FOR
SELECT product_id, name, price, sold_count FROM exp_idx_products
WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000
ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY;
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));

PROMPT
PROMPT ==== 1.4 Q3: Covering Query / Index-Only Scan (khong can doc bang chinh) ====
-- Khi SELECT chỉ lấy các cột đã nằm sẵn trong ix_exp_esr, Oracle bỏ hẳn bước TABLE ACCESS BY INDEX ROWID
EXEC exp_idx_bench('Q3 [Co doc bang] SELECT them name, stock', q'[SELECT category_id, sold_count, price, name, stock FROM exp_idx_products WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000]');
EXEC exp_idx_bench('Q3 [Index-Only Scan] chi SELECT cot trong index', q'[SELECT category_id, sold_count, price FROM exp_idx_products WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000]');

EXPLAIN PLAN FOR
SELECT category_id, sold_count, price FROM exp_idx_products
WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000;
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));

PROMPT
PROMPT ==== 1.5 Invisible Index: an/hien index an toan khong can DROP ====
ALTER INDEX ix_exp_esr INVISIBLE;
EXPLAIN PLAN FOR
SELECT category_id, sold_count, price FROM exp_idx_products
WHERE category_id = 5 AND status = 'ACTIVE' AND price BETWEEN 500000 AND 3000000;
PROMPT >> Sau khi ALTER INDEX ix_exp_esr INVISIBLE (CBO quay ve FULL SCAN):
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));
ALTER INDEX ix_exp_esr VISIBLE;

PROMPT
PROMPT ==== 1.6 Dung luong cac index trong TN1 ====
SELECT segment_name, segment_type, blocks, ROUND(bytes / 1024, 1) AS size_kb
FROM user_segments
WHERE segment_name IN ('EXP_IDX_PRODUCTS', 'IX_EXP_UPPER_NAME', 'IX_EXP_ESR')
ORDER BY segment_type DESC, segment_name;

EXIT
