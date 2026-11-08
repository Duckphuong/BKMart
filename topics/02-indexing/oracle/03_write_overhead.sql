-- =====================================================================
-- Topic 02 · Indexing · Oracle — Thí nghiệm 3: Chi phí ghi (Write Overhead)
-- Đo thời gian INSERT 100.000 dòng & UPDATE 20.000 dòng khi bảng có 0, 3 và 6 index phụ
-- (cùng kịch bản với mongo/03_write_overhead.js) + tác hại của Bitmap Index với OLTP DML.
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/02-indexing/oracle/03_write_overhead.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF TIMING OFF SQLBLANKLINES ON
DEFINE N = 100000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN ('EXP_IDX_WRITE_SRC', 'EXP_IDX_WRITE')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/

-- Bảng nguồn dựng sẵn trong bộ nhớ để chỉ đo đúng thời gian ghi vào bảng đích + bảo trì index
CREATE TABLE exp_idx_write_src AS
SELECT LEVEL AS product_id,
       1 + MOD(LEVEL, 200) AS shop_id,
       1 + MOD(LEVEL * 17, 25) AS category_id,
       'San pham thu nghiem toc do ghi ' || LEVEL AS name,
       50000 + MOD(LEVEL * 7919, 2000) * 10000 AS price,
       MOD(LEVEL * 31, 150) AS stock,
       MOD(LEVEL * 101, 5000) AS sold_count,
       ROUND(3.0 + MOD(LEVEL, 21) / 10, 1) AS rating_avg,
       CASE WHEN MOD(LEVEL, 10) = 0 THEN 'HIDDEN' ELSE 'ACTIVE' END AS status,
       TIMESTAMP '2026-01-01 00:00:00' + NUMTODSINTERVAL(MOD(LEVEL, 300), 'DAY') AS created_at
FROM dual CONNECT BY LEVEL <= &N;

CREATE TABLE exp_idx_write (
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

CREATE OR REPLACE PROCEDURE exp_measure_write(p_label VARCHAR2) AS
  t0 TIMESTAMP; d_ins NUMBER; d_upd NUMBER; kb_tab NUMBER; kb_idx NUMBER;
BEGIN
  EXECUTE IMMEDIATE 'TRUNCATE TABLE exp_idx_write';

  t0 := SYSTIMESTAMP;
  INSERT INTO exp_idx_write SELECT * FROM exp_idx_write_src;
  COMMIT;
  d_ins := (EXTRACT(MINUTE FROM (SYSTIMESTAMP - t0)) * 60 + EXTRACT(SECOND FROM (SYSTIMESTAMP - t0))) * 1000;

  t0 := SYSTIMESTAMP;
  UPDATE exp_idx_write
  SET price = price + 1000, sold_count = sold_count + 1, status = DECODE(status, 'ACTIVE', 'HIDDEN', 'ACTIVE')
  WHERE product_id <= 20000;
  COMMIT;
  d_upd := (EXTRACT(MINUTE FROM (SYSTIMESTAMP - t0)) * 60 + EXTRACT(SECOND FROM (SYSTIMESTAMP - t0))) * 1000;

  SELECT NVL(ROUND(SUM(bytes)/1024, 1), 0) INTO kb_tab
  FROM user_segments WHERE segment_name = 'EXP_IDX_WRITE';

  SELECT NVL(ROUND(SUM(bytes)/1024, 1), 0) INTO kb_idx
  FROM user_segments
  WHERE segment_name IN (SELECT index_name FROM user_indexes WHERE table_name = 'EXP_IDX_WRITE');

  DBMS_OUTPUT.PUT_LINE(
    RPAD(p_label, 38) ||
    ' INSERT 100k=' || LPAD(TO_CHAR(d_ins, 'FM99990'), 6) || ' ms |' ||
    ' UPDATE 20k='  || LPAD(TO_CHAR(d_upd, 'FM99990'), 6) || ' ms |' ||
    ' Table='       || LPAD(TO_CHAR(kb_tab, 'FM99990.0'), 7) || ' KB |' ||
    ' Index='       || LPAD(TO_CHAR(kb_idx, 'FM99990.0'), 8) || ' KB'
  );
END;
/

PROMPT
PROMPT ==== 3.1 So sanh INSERT 100.000 dong va UPDATE 20.000 dong voi 0, 3 va 6 index phu ====

-- Mức 0: chỉ có PK
EXEC exp_measure_write('0 index phu (chi co PK)');

-- Mức 3: thêm 3 index phụ
CREATE INDEX ix_w_1 ON exp_idx_write(shop_id);
CREATE INDEX ix_w_2 ON exp_idx_write(category_id, status, sold_count DESC, price);
CREATE INDEX ix_w_3 ON exp_idx_write(UPPER(name));
EXEC exp_measure_write('3 index phu (FK + ESR + UPPER)');

-- Mức 6: thêm 3 index phụ nữa (tổng 6 index phụ + 1 PK)
CREATE INDEX ix_w_4 ON exp_idx_write(status, price);
CREATE INDEX ix_w_5 ON exp_idx_write(status, created_at DESC);
CREATE INDEX ix_w_6 ON exp_idx_write(rating_avg, sold_count DESC);
EXEC exp_measure_write('6 index phu (+ 1 PK = 7 index)');

-- Thử thêm 1 Bitmap Index trên status để thấy chi phí cập nhật bitmap khi UPDATE cột status
CREATE BITMAP INDEX bix_w_status ON exp_idx_write(status);
EXEC exp_measure_write('6 B-Tree + 1 Bitmap Index (status)');

DROP TABLE exp_idx_write_src PURGE;
EXIT
