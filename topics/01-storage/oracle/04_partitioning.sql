-- =====================================================================
-- Topic 01 · Storage · Oracle — Thí nghiệm 4: Partitioning bảng đơn hàng theo tháng
-- 1.000.000 đơn hàng trong 24 tháng. So sánh:
--   exp_orders_heap : bảng thường
--   exp_orders_part : INTERVAL partition theo tháng (Oracle tự tạo partition khi có tháng mới)
-- Đo: truy vấn doanh thu 1 tháng (partition pruning) và xóa dữ liệu cũ (DELETE vs DROP PARTITION).
-- MongoDB không có partition trên 1 node: tương đương là sharding (cần cluster) — xem README.
-- Chạy (user bkmart): ... @/opt/bkmart/topics/01-storage/oracle/04_partitioning.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF
DEFINE N = 1000000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN ('EXP_ORDERS_HEAP','EXP_ORDERS_PART')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' PURGE';
  END LOOP;
END;
/

PROMPT ==== 4.1 Sinh &N don hang trai deu 24 thang gan nhat ====
SET TIMING ON
CREATE TABLE exp_orders_heap NOLOGGING AS
SELECT ROWNUM AS order_id,
       MOD(ROWNUM * 7, 500) + 1 AS buyer_id,
       MOD(ROWNUM * 13, 50) + 1 AS shop_id,
       DECODE(MOD(ROWNUM, 10), 0, 'CANCELLED', 'DELIVERED') AS status,
       (MOD(ROWNUM * 7919, 2000) + 50) * 1000 AS total,
       CAST(TRUNC(SYSDATE) - MOD(ROWNUM * 31, 730) - MOD(ROWNUM, 86400) / 86400 AS TIMESTAMP) AS created_at
-- tích Descartes 1000 x 1000 dòng: cách sinh nhanh 1 triệu dòng mà không tốn bộ nhớ như CONNECT BY 1e6
FROM (SELECT 1 FROM dual CONNECT BY LEVEL <= 1000) a, (SELECT 1 FROM dual CONNECT BY LEVEL <= 1000) b
WHERE ROWNUM <= &N;

CREATE TABLE exp_orders_part
PARTITION BY RANGE (created_at) INTERVAL (NUMTOYMINTERVAL(1, 'MONTH'))
(PARTITION p_old VALUES LESS THAN (TIMESTAMP '2024-01-01 00:00:00'))
NOLOGGING AS SELECT * FROM exp_orders_heap;
SET TIMING OFF

BEGIN
  DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_ORDERS_HEAP');
  DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_ORDERS_PART');
END;
/

PROMPT
PROMPT ==== 4.2 Cac partition Oracle tu tao (moi thang 1 partition) ====
COLUMN partition_name FORMAT A14
COLUMN high_value FORMAT A42
SELECT COUNT(*) AS so_partition, SUM(num_rows) AS tong_dong FROM user_tab_partitions WHERE table_name = 'EXP_ORDERS_PART';
SELECT partition_name, num_rows, blocks FROM user_tab_partitions WHERE table_name = 'EXP_ORDERS_PART' ORDER BY partition_position DESC FETCH FIRST 4 ROWS ONLY;

PROMPT
PROMPT ==== 4.3 Ke hoach thuc thi: doanh thu thang truoc ====
EXPLAIN PLAN SET STATEMENT_ID = 'heap' FOR
  SELECT SUM(total) FROM exp_orders_heap WHERE status = 'DELIVERED'
   AND created_at >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -1) AND created_at < TRUNC(SYSDATE, 'MM');
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, 'heap', 'BASIC +ROWS +COST'));
EXPLAIN PLAN SET STATEMENT_ID = 'part' FOR
  SELECT SUM(total) FROM exp_orders_part WHERE status = 'DELIVERED'
   AND created_at >= ADD_MONTHS(TRUNC(SYSDATE, 'MM'), -1) AND created_at < TRUNC(SYSDATE, 'MM');
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, 'part', 'BASIC +ROWS +COST +PARTITION'));

PROMPT
PROMPT ==== 4.4 Thoi gian truy van 1 thang ====
CREATE OR REPLACE PROCEDURE exp_bench(p_label VARCHAR2, p_sql VARCHAR2, p_runs PLS_INTEGER DEFAULT 5) AS
  t0 TIMESTAMP; n NUMBER; total NUMBER := 0; d INTERVAL DAY TO SECOND;
BEGIN
  EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM (' || p_sql || ')' INTO n;
  FOR i IN 1 .. p_runs LOOP
    t0 := SYSTIMESTAMP;
    EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM (' || p_sql || ')' INTO n;
    d := SYSTIMESTAMP - t0;
    total := total + (EXTRACT(MINUTE FROM d) * 60 + EXTRACT(SECOND FROM d)) * 1000;
  END LOOP;
  DBMS_OUTPUT.PUT_LINE(RPAD(p_label, 48) || ' rows=' || LPAD(n, 7) || '   avg=' || LPAD(TO_CHAR(total / p_runs, 'FM99990.00'), 9) || ' ms');
END;
/
EXEC exp_bench('Bang thuong   - don thang truoc', q'[SELECT order_id, total FROM exp_orders_heap WHERE created_at >= ADD_MONTHS(TRUNC(SYSDATE,'MM'),-1) AND created_at < TRUNC(SYSDATE,'MM')]')
EXEC exp_bench('Partition     - don thang truoc', q'[SELECT order_id, total FROM exp_orders_part WHERE created_at >= ADD_MONTHS(TRUNC(SYSDATE,'MM'),-1) AND created_at < TRUNC(SYSDATE,'MM')]')
EXEC exp_bench('Bang thuong   - ca 24 thang (khong loc)', q'[SELECT order_id, total FROM exp_orders_heap]')
EXEC exp_bench('Partition     - ca 24 thang (khong loc)', q'[SELECT order_id, total FROM exp_orders_part]')

PROMPT
PROMPT ==== 4.5 Luu tru du lieu cu: bo don hang cua 6 thang cu nhat ====
DECLARE
  oldest DATE;
  t0 TIMESTAMP; d INTERVAL DAY TO SECOND; n NUMBER;
  FUNCTION ms(x INTERVAL DAY TO SECOND) RETURN VARCHAR2 IS
  BEGIN RETURN TO_CHAR((EXTRACT(MINUTE FROM x) * 60 + EXTRACT(SECOND FROM x)) * 1000, 'FM999990') || ' ms'; END;
BEGIN
  SELECT TRUNC(MIN(created_at), 'MM') INTO oldest FROM exp_orders_heap;
  DBMS_OUTPUT.PUT_LINE('Xoa don truoc ' || TO_CHAR(ADD_MONTHS(oldest, 6), 'YYYY-MM-DD'));

  -- Bảng thường: DELETE từng dòng -> mỗi dòng sinh undo + redo
  t0 := SYSTIMESTAMP;
  DELETE FROM exp_orders_heap WHERE created_at < ADD_MONTHS(oldest, 6);
  n := SQL%ROWCOUNT;
  COMMIT;
  DBMS_OUTPUT.PUT_LINE(RPAD('Bang thuong: DELETE ' || n || ' dong', 48) || ms(SYSTIMESTAMP - t0));

  -- Partition: DROP 6 partition -> chỉ sửa metadata, không đọc từng dòng (DDL không nhận bind -> dùng literal)
  t0 := SYSTIMESTAMP;
  FOR i IN 0 .. 5 LOOP
    EXECUTE IMMEDIATE 'ALTER TABLE exp_orders_part DROP PARTITION FOR (TIMESTAMP '''
      || TO_CHAR(ADD_MONTHS(oldest, i), 'YYYY-MM-DD') || ' 00:00:00'')';
  END LOOP;
  DBMS_OUTPUT.PUT_LINE(RPAD('Partition: DROP 6 partition', 48) || ms(SYSTIMESTAMP - t0));
END;
/
SELECT (SELECT COUNT(*) FROM exp_orders_heap) AS heap_con_lai, (SELECT COUNT(*) FROM exp_orders_part) AS part_con_lai FROM dual;
EXIT
