-- =====================================================================
-- Topic 05 · Query Processing · Oracle — Thí nghiệm 1:
--   1) Hard Parse (nối chuỗi) vs Soft Parse (Bind Variable)
--   2) Cost-Based Optimizer (CBO), Thống kê DBMS_STATS & Histogram trên dữ liệu lệch
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/05-query-processing/oracle/01_parse_and_stats.sql
-- =====================================================================
SET LINES 220 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF TIMING OFF SQLBLANKLINES ON
DEFINE N = 50000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name = 'EXP_QP_STATS') LOOP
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
PROMPT ==== 1.1 Tao bang EXP_QP_STATS (&N dong, phan phoi status rat lech: 95% DELIVERED, 1% PENDING) ====
CREATE TABLE exp_qp_stats (
  order_id   NUMBER PRIMARY KEY,
  buyer_id   NUMBER        NOT NULL,
  status     VARCHAR2(12)  NOT NULL,
  total      NUMBER(14,0)  NOT NULL,
  note       VARCHAR2(120) NOT NULL
);

INSERT /*+ APPEND */ INTO exp_qp_stats
SELECT LEVEL AS order_id,
       1 + MOD(LEVEL, 2000) AS buyer_id,
       CASE
         WHEN MOD(LEVEL, 100) = 0 THEN 'PENDING'      -- 1% (500 dòng)
         WHEN MOD(LEVEL, 25)  = 1 THEN 'CANCELLED'    -- 4% (2.000 dòng)
         ELSE 'DELIVERED'                             -- 95% (47.500 dòng)
       END AS status,
       100000 + MOD(LEVEL * 7919, 5000) * 1000 AS total,
       RPAD('Ghi chu don hang ' || LEVEL, 100, '.') AS note
FROM dual CONNECT BY LEVEL <= &N;
COMMIT;

CREATE INDEX ix_exp_qp_status ON exp_qp_stats(status);

PROMPT
PROMPT ==== 1.2 Hard Parse (noi chuoi literal) vs Soft Parse (Bind Variable) tren 1.000 lan truy van ====
DECLARE
  t0 TIMESTAMP;
  d_hard NUMBER;
  d_soft NUMBER;
  v_total NUMBER;
BEGIN
  -- 1. Hard Parse: mỗi câu SQL là 1 chuỗi khác nhau -> Oracle phải parse + optimize lại 1.000 lần
  t0 := SYSTIMESTAMP;
  FOR i IN 1 .. 1000 LOOP
    EXECUTE IMMEDIATE 'SELECT total FROM exp_qp_stats WHERE order_id = ' || i || ' AND /* hard_parse_demo */ 1=1' INTO v_total;
  END LOOP;
  d_hard := (EXTRACT(MINUTE FROM (SYSTIMESTAMP - t0)) * 60 + EXTRACT(SECOND FROM (SYSTIMESTAMP - t0))) * 1000;

  -- 2. Soft Parse: dùng bind variable :id -> chỉ parse 1 lần, tái sử dụng execution plan 999 lần
  t0 := SYSTIMESTAMP;
  FOR i IN 1 .. 1000 LOOP
    EXECUTE IMMEDIATE 'SELECT total FROM exp_qp_stats WHERE order_id = :id AND /* soft_parse_demo */ 1=1' INTO v_total USING i;
  END LOOP;
  d_soft := (EXTRACT(MINUTE FROM (SYSTIMESTAMP - t0)) * 60 + EXTRACT(SECOND FROM (SYSTIMESTAMP - t0))) * 1000;

  DBMS_OUTPUT.PUT_LINE(RPAD('1.000 truy van noi chuoi (Hard Parse)', 56) || LPAD(TO_CHAR(d_hard, 'FM99990.00'), 10) || ' ms');
  DBMS_OUTPUT.PUT_LINE(RPAD('1.000 truy van dung Bind Variable :id (Soft Parse)', 56) || LPAD(TO_CHAR(d_soft, 'FM99990.00'), 10) || ' ms');
  DBMS_OUTPUT.PUT_LINE(RPAD('Ti le tang toc nho Bind Variable', 56) || LPAD(TO_CHAR(d_hard / NULLIF(d_soft, 0), 'FM9990.0'), 9) || 'x');
END;
/

PROMPT
PROMPT ==== 1.3 Anh huong cua Thong ke (DBMS_STATS) va Histogram tren du lieu lech ====
-- Khi thu thập thống kê KHÔNG có Histogram (SIZE 1): CBO tưởng mỗi trạng thái đều chiếm 33,3% (16.667 dòng)!
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_QP_STATS', method_opt => 'FOR ALL COLUMNS SIZE 1', cascade => TRUE);

PROMPT >> [Chua co Histogram] Truy van status = 'PENDING' (thuc te chi 500 dong, nhung CBO uoc luong 16.667 dong):
EXPLAIN PLAN FOR SELECT * FROM exp_qp_stats WHERE status = 'PENDING';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +ROWS +COST'));

-- Khi thu thập thống kê CÓ Histogram (SIZE AUTO / SKEWONLY): CBO biết chính xác PENDING = 500 dòng (1%) và DELIVERED = 47.500 dòng (95%)
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_QP_STATS', method_opt => 'FOR COLUMNS SIZE 254 status', cascade => TRUE);

PROMPT >> [Co Frequency Histogram] Truy van status = 'PENDING' (1% = 500 dong -> CBO chon INDEX RANGE SCAN):
EXPLAIN PLAN FOR SELECT * FROM exp_qp_stats WHERE status = 'PENDING';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +ROWS +COST'));

PROMPT >> [Co Frequency Histogram] Truy van status = 'DELIVERED' (95% = 47.500 dong -> CBO chon TABLE ACCESS FULL):
EXPLAIN PLAN FOR SELECT * FROM exp_qp_stats WHERE status = 'DELIVERED';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +ROWS +COST'));

EXEC exp_qp_bench('PENDING (1% = 500 dong) - INDEX RANGE SCAN', q'[SELECT * FROM exp_qp_stats WHERE status = 'PENDING']');
EXEC exp_qp_bench('PENDING (1% = 500 dong) - ep Hint FULL SCAN', q'[SELECT /*+ FULL(exp_qp_stats) */ * FROM exp_qp_stats WHERE status = 'PENDING']');
EXEC exp_qp_bench('DELIVERED (95% = 47.500 dong) - TABLE ACCESS FULL', q'[SELECT * FROM exp_qp_stats WHERE status = 'DELIVERED']');
EXEC exp_qp_bench('DELIVERED (95% = 47.500 dong) - ep Hint INDEX (sai)', q'[SELECT /*+ INDEX(exp_qp_stats ix_exp_qp_status) */ * FROM exp_qp_stats WHERE status = 'DELIVERED']');

EXIT
