-- =====================================================================
-- Topic 05 · Query Processing · Oracle — Thí nghiệm 2:
--   1) So sánh 3 thuật toán kết nối: Nested Loops (USE_NL), Hash Join (USE_HASH), Sort-Merge Join (USE_MERGE)
--   2) Truy vấn "Đơn hàng kèm sản phẩm kèm shop" (đối chiếu trực tiếp với $lookup & Embedded bên MongoDB)
-- Cùng 500 shop, 50.000 đơn hàng và 100.000 dòng chi tiết đơn với mongo/02_lookup_vs_embedding.js.
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/05-query-processing/oracle/02_join_algorithms.sql
-- =====================================================================
SET LINES 220 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF TIMING OFF SQLBLANKLINES ON

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN ('EXP_QP_ITEMS', 'EXP_QP_ORDERS', 'EXP_QP_SHOPS')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/

CREATE OR REPLACE PROCEDURE exp_qp_bench(p_label VARCHAR2, p_sql VARCHAR2, p_runs PLS_INTEGER DEFAULT 5) AS
  t0 TIMESTAMP; n NUMBER; total NUMBER := 0; d INTERVAL DAY TO SECOND;
BEGIN
  EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM (' || p_sql || ')' INTO n;
  FOR i IN 1 .. p_runs LOOP
    t0 := SYSTIMESTAMP;
    EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM (' || p_sql || ')' INTO n;
    d := SYSTIMESTAMP - t0;
    total := total + (EXTRACT(MINUTE FROM d) * 60 + EXTRACT(SECOND FROM d)) * 1000;
  END LOOP;
  DBMS_OUTPUT.PUT_LINE(RPAD(p_label, 56) || ' rows=' || LPAD(n, 7) || '   avg=' || LPAD(TO_CHAR(total / p_runs, 'FM99990.00'), 9) || ' ms');
END;
/

PROMPT
PROMPT ==== 2.1 Tao 3 bang: EXP_QP_SHOPS (500), EXP_QP_ORDERS (50.000), EXP_QP_ITEMS (100.000) ====
CREATE TABLE exp_qp_shops (
  shop_id NUMBER PRIMARY KEY,
  name    VARCHAR2(100) NOT NULL,
  city    VARCHAR2(40)  NOT NULL
);

INSERT /*+ APPEND */ INTO exp_qp_shops
SELECT LEVEL AS shop_id,
       'Shop Chinh Hang ' || LEVEL AS name,
       DECODE(MOD(LEVEL, 3), 0, 'HCM', 1, 'HN', 'DN') AS city
FROM dual CONNECT BY LEVEL <= 500;
COMMIT;

CREATE TABLE exp_qp_orders (
  order_id   NUMBER PRIMARY KEY,
  buyer_id   NUMBER       NOT NULL,
  shop_id    NUMBER       NOT NULL REFERENCES exp_qp_shops(shop_id),
  status     VARCHAR2(12) NOT NULL,
  total      NUMBER(14,0) NOT NULL,
  created_at TIMESTAMP    NOT NULL
);

INSERT /*+ APPEND */ INTO exp_qp_orders
SELECT LEVEL AS order_id,
       1 + MOD(LEVEL, 2500) AS buyer_id,        -- mỗi buyer có đúng 20 đơn hàng
       1 + MOD(LEVEL, 500)  AS shop_id,         -- mỗi shop có 100 đơn hàng
       DECODE(MOD(LEVEL, 5), 0, 'CANCELLED', 'DELIVERED') AS status,
       250000 + MOD(LEVEL * 101, 2000) * 1000 AS total,
       TIMESTAMP '2026-01-01 00:00:00' + NUMTODSINTERVAL(MOD(LEVEL, 300), 'DAY') AS created_at
FROM dual CONNECT BY LEVEL <= 50000;
COMMIT;

-- Mỗi đơn hàng có đúng 2 dòng chi tiết sản phẩm -> tổng 100.000 dòng
CREATE TABLE exp_qp_items (
  order_id     NUMBER        NOT NULL REFERENCES exp_qp_orders(order_id),
  item_no      NUMBER(2,0)   NOT NULL,
  product_id   NUMBER        NOT NULL,
  product_name VARCHAR2(100) NOT NULL,
  quantity     NUMBER(4,0)   NOT NULL,
  unit_price   NUMBER(12,0)  NOT NULL,
  CONSTRAINT pk_exp_qp_items PRIMARY KEY (order_id, item_no)
);

INSERT /*+ APPEND */ INTO exp_qp_items
SELECT o.order_id,
       k.item_no,
       1 + MOD(o.order_id * k.item_no * 13, 10000) AS product_id,
       'San pham ' || (1 + MOD(o.order_id * k.item_no * 13, 10000)) AS product_name,
       k.item_no AS quantity,
       100000 + MOD(o.order_id * k.item_no * 37, 1000) * 1000 AS unit_price
FROM exp_qp_orders o
CROSS JOIN (SELECT 1 AS item_no FROM dual UNION ALL SELECT 2 AS item_no FROM dual) k;
COMMIT;

CREATE INDEX ix_exp_qp_ord_buyer ON exp_qp_orders(buyer_id);
CREATE INDEX ix_exp_qp_ord_shop  ON exp_qp_orders(shop_id);

EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_QP_SHOPS',  cascade => TRUE);
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_QP_ORDERS', cascade => TRUE);
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_QP_ITEMS',  cascade => TRUE);

PROMPT
PROMPT ==== 2.2 Kich ban A (OLTP - tap nho): Lay don hang + san pham + shop cua 1 khach hang (buyer_id = 42 -> 20 don, 40 dong) ====
-- Khi tập ngoài nhỏ (20 đơn) và có index PK trên bảng trong, Nested Loops là tối ưu nhất
EXEC exp_qp_bench('Kich ban A [CBO tu chon: Nested Loops]', q'[SELECT o.order_id, o.total, s.name AS shop_name, i.product_name, i.quantity FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.buyer_id = 42]');
EXEC exp_qp_bench('Kich ban A [Ep Hint USE_NL (Nested Loops)]', q'[SELECT /*+ LEADING(o s i) USE_NL(s i) */ o.order_id, o.total, s.name AS shop_name, i.product_name, i.quantity FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.buyer_id = 42]');
EXEC exp_qp_bench('Kich ban A [Ep Hint USE_HASH (Hash Join)]', q'[SELECT /*+ LEADING(o s i) USE_HASH(s i) */ o.order_id, o.total, s.name AS shop_name, i.product_name, i.quantity FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.buyer_id = 42]');
EXEC exp_qp_bench('Kich ban A [Ep Hint USE_MERGE (Sort-Merge)]', q'[SELECT /*+ LEADING(o s i) USE_MERGE(s i) */ o.order_id, o.total, s.name AS shop_name, i.product_name, i.quantity FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.buyer_id = 42]');

EXPLAIN PLAN FOR
SELECT o.order_id, o.total, s.name AS shop_name, i.product_name, i.quantity
FROM exp_qp_orders o
JOIN exp_qp_shops s ON s.shop_id = o.shop_id
JOIN exp_qp_items i ON i.order_id = o.order_id
WHERE o.buyer_id = 42;
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +ROWS +COST'));

PROMPT
PROMPT ==== 2.3 Kich ban B (OLAP - tap lon): Ket noi toan bo 50.000 don + 100.000 dong + 500 shop de tinh doanh thu theo thanh pho ====
-- Khi kết nối tập dữ liệu lớn, Hash Join vượt trội hoàn toàn so với Nested Loops và Sort-Merge
EXEC exp_qp_bench('Kich ban B [CBO tu chon: Hash Join]', q'[SELECT s.city, SUM(i.quantity * i.unit_price) AS revenue FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.status = 'DELIVERED' GROUP BY s.city]');
EXEC exp_qp_bench('Kich ban B [Ep Hint USE_HASH (Hash Join)]', q'[SELECT /*+ LEADING(s o i) USE_HASH(o i) */ s.city, SUM(i.quantity * i.unit_price) AS revenue FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.status = 'DELIVERED' GROUP BY s.city]');
EXEC exp_qp_bench('Kich ban B [Ep Hint USE_MERGE (Sort-Merge)]', q'[SELECT /*+ LEADING(o i s) USE_MERGE(i s) */ s.city, SUM(i.quantity * i.unit_price) AS revenue FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.status = 'DELIVERED' GROUP BY s.city]');
EXEC exp_qp_bench('Kich ban B [Ep Hint USE_NL (Nested Loops)]', q'[SELECT /*+ LEADING(o s i) USE_NL(s i) */ s.city, SUM(i.quantity * i.unit_price) AS revenue FROM exp_qp_orders o JOIN exp_qp_shops s ON s.shop_id = o.shop_id JOIN exp_qp_items i ON i.order_id = o.order_id WHERE o.status = 'DELIVERED' GROUP BY s.city]');

EXPLAIN PLAN FOR
SELECT s.city, SUM(i.quantity * i.unit_price) AS revenue
FROM exp_qp_orders o
JOIN exp_qp_shops s ON s.shop_id = o.shop_id
JOIN exp_qp_items i ON i.order_id = o.order_id
WHERE o.status = 'DELIVERED'
GROUP BY s.city;
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +ROWS +COST'));

EXIT
