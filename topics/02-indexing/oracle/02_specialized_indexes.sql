-- =====================================================================
-- Topic 02 · Indexing · Oracle — Thí nghiệm 2: Bitmap Index, Filtered B-Tree
-- (tương đương Partial Index), JSON Function-Based Index & Oracle Text
-- Cùng 100.000 dòng và công thức sinh dữ liệu với mongo/02_specialized_indexes.js.
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/02-indexing/oracle/02_specialized_indexes.sql
-- =====================================================================
SET LINES 220 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF TIMING OFF SQLBLANKLINES ON
DEFINE N = 100000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name = 'EXP_IDX_SPECIAL') LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/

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
PROMPT ==== 2.1 Tao bang EXP_IDX_SPECIAL (&N dong: status, payment_method, region, description, attrs JSON) ====
CREATE TABLE exp_idx_special (
  item_id        NUMBER PRIMARY KEY,
  status         VARCHAR2(12)  NOT NULL,
  payment_method VARCHAR2(10)  NOT NULL,
  region         VARCHAR2(10)  NOT NULL,
  description    VARCHAR2(300) NOT NULL,
  attrs          JSON          NOT NULL
);

INSERT /*+ APPEND */ INTO exp_idx_special
SELECT LEVEL AS item_id,
       CASE
         WHEN MOD(LEVEL, 20) = 0 THEN 'PENDING'
         WHEN MOD(LEVEL, 10) = 1 THEN 'CANCELLED'
         ELSE 'DELIVERED'
       END AS status,
       DECODE(MOD(LEVEL, 3), 0, 'COD', 1, 'BANK', 'EWALLET') AS payment_method,
       DECODE(MOD(LEVEL, 4), 0, 'HCM', 1, 'HN', 2, 'DN', 'CT') AS region,
       'San pham chinh hang bao hanh 24 thang ' ||
       CASE WHEN MOD(LEVEL, 25) = 0 THEN 'chong nuoc ip68 cao cap ' ELSE 'tieu chuan ' END ||
       'ma so ' || LEVEL AS description,
       JSON_OBJECT(
         'brand' VALUE DECODE(MOD(LEVEL, 5), 0, 'Asus', 1, 'Samsung', 2, 'Sony', 3, 'Coolmate', 'Logitech'),
         'ram'   VALUE DECODE(MOD(LEVEL, 4), 0, '8GB', 1, '16GB', 2, '32GB', '64GB'),
         'tag'   VALUE CASE WHEN MOD(LEVEL, 25) = 0 THEN 'waterproof' ELSE 'standard' END
       ) AS attrs
FROM dual CONNECT BY LEVEL <= &N;
COMMIT;

EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_IDX_SPECIAL', cascade => TRUE);

PROMPT
PROMPT ==== 2.2 Q4a: Loc ket hop nhieu cot it gia tri (Bitmap Index vs B-Tree) ====
-- Tìm các dòng: status = 'DELIVERED' AND payment_method = 'EWALLET' AND region = 'HCM'
EXEC exp_idx_bench('Q4a [Chua co index] 3 dieu kien cardinality thap', q'[SELECT item_id FROM exp_idx_special WHERE status = 'DELIVERED' AND payment_method = 'EWALLET' AND region = 'HCM']');

-- Tạo 3 B-Tree index riêng lẻ
CREATE INDEX ix_exp_bt_status ON exp_idx_special(status);
CREATE INDEX ix_exp_bt_pay    ON exp_idx_special(payment_method);
CREATE INDEX ix_exp_bt_region ON exp_idx_special(region);
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_IDX_SPECIAL', cascade => TRUE);
EXEC exp_idx_bench('Q4a [3 B-Tree index rieng le]', q'[SELECT item_id FROM exp_idx_special WHERE status = 'DELIVERED' AND payment_method = 'EWALLET' AND region = 'HCM']');

SELECT segment_name, ROUND(bytes / 1024, 1) AS btree_kb
FROM user_segments WHERE segment_name IN ('IX_EXP_BT_STATUS', 'IX_EXP_BT_PAY', 'IX_EXP_BT_REGION') ORDER BY 1;

DROP INDEX ix_exp_bt_status;
DROP INDEX ix_exp_bt_pay;
DROP INDEX ix_exp_bt_region;

-- Tạo 3 Bitmap index (kết hợp bằng phép BITMAP AND cực gọn và nhanh)
CREATE BITMAP INDEX bix_exp_status ON exp_idx_special(status);
CREATE BITMAP INDEX bix_exp_pay    ON exp_idx_special(payment_method);
CREATE BITMAP INDEX bix_exp_region ON exp_idx_special(region);
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_IDX_SPECIAL', cascade => TRUE);
EXEC exp_idx_bench('Q4a [3 Bitmap Index -> BITMAP AND]', q'[SELECT item_id FROM exp_idx_special WHERE status = 'DELIVERED' AND payment_method = 'EWALLET' AND region = 'HCM']');

EXPLAIN PLAN FOR
SELECT item_id FROM exp_idx_special WHERE status = 'DELIVERED' AND payment_method = 'EWALLET' AND region = 'HCM';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));

SELECT segment_name, ROUND(bytes / 1024, 1) AS bitmap_kb
FROM user_segments WHERE segment_name IN ('BIX_EXP_STATUS', 'BIX_EXP_PAY', 'BIX_EXP_REGION') ORDER BY 1;

DROP INDEX bix_exp_status;
DROP INDEX bix_exp_pay;
DROP INDEX bix_exp_region;

PROMPT
PROMPT ==== 2.3 Q4b: Filtered Function-Based Index (tuong duong Partial Index cua MongoDB) ====
-- Chỉ 5% đơn hàng (5.000 / 100.000) ở trạng thái PENDING cần quét xử lý.
-- Oracle không lưu khóa hoàn toàn NULL vào B-Tree -> dùng CASE WHEN status='PENDING' THEN item_id END
CREATE INDEX ix_exp_full_status ON exp_idx_special(status, item_id);
CREATE INDEX ix_exp_partial_pending ON exp_idx_special(CASE WHEN status = 'PENDING' THEN item_id END);
EXEC DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_IDX_SPECIAL', cascade => TRUE);

EXEC exp_idx_bench('Q4b [Filtered Index chi luu PENDING (5%)]', q'[SELECT item_id FROM exp_idx_special WHERE (CASE WHEN status = 'PENDING' THEN item_id END) IS NOT NULL]');

SELECT segment_name, blocks, ROUND(bytes / 1024, 1) AS size_kb
FROM user_segments WHERE segment_name IN ('IX_EXP_FULL_STATUS', 'IX_EXP_PARTIAL_PENDING') ORDER BY 1;

DROP INDEX ix_exp_full_status;
DROP INDEX ix_exp_partial_pending;

PROMPT
PROMPT ==== 2.4 Q5: Tim kiem tren thuoc tinh JSON (Function-Based JSON Index vs Wildcard MongoDB) ====
-- Tìm sản phẩm có brand = 'Asus' và ram = '16GB' (5.000 dòng)
EXEC exp_idx_bench('Q5 [Chua co JSON index] JSON_VALUE brand+ram', q'[SELECT item_id FROM exp_idx_special WHERE JSON_VALUE(attrs, '$.brand' RETURNING VARCHAR2(30)) = 'Asus' AND JSON_VALUE(attrs, '$.ram' RETURNING VARCHAR2(10)) = '16GB']');

CREATE INDEX ix_exp_json_brand_ram ON exp_idx_special(
  JSON_VALUE(attrs, '$.brand' RETURNING VARCHAR2(30)),
  JSON_VALUE(attrs, '$.ram'   RETURNING VARCHAR2(10))
);
EXEC DBMS_STATS.GATHER_INDEX_STATS(USER, 'IX_EXP_JSON_BRAND_RAM');

EXEC exp_idx_bench('Q5 [Co Function-Based JSON Index (brand, ram)]', q'[SELECT item_id FROM exp_idx_special WHERE JSON_VALUE(attrs, '$.brand' RETURNING VARCHAR2(30)) = 'Asus' AND JSON_VALUE(attrs, '$.ram' RETURNING VARCHAR2(10)) = '16GB']');

EXPLAIN PLAN FOR
SELECT item_id FROM exp_idx_special
WHERE JSON_VALUE(attrs, '$.brand' RETURNING VARCHAR2(30)) = 'Asus'
  AND JSON_VALUE(attrs, '$.ram'   RETURNING VARCHAR2(10)) = '16GB';
SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, NULL, 'BASIC +COST'));

PROMPT
PROMPT ==== 2.5 Q6: Tim kiem tu khoa giua chuoi LIKE '%...%' vs JSON/Tag Index ====
-- LIKE '%chong nuoc%' có ký tự % ở đầu nên KHÔNG dùng được B-Tree trên cột description (4.000 dòng khớp)
EXEC exp_idx_bench('Q6 [LIKE %chong nuoc% tren description] FULL SCAN', q'[SELECT item_id FROM exp_idx_special WHERE description LIKE '%chong nuoc%']');

-- Khi tách từ khóa/tag vào trường có index (hoặc Oracle Text / JSON index):
CREATE INDEX ix_exp_json_tag ON exp_idx_special(JSON_VALUE(attrs, '$.tag' RETURNING VARCHAR2(20)));
EXEC DBMS_STATS.GATHER_INDEX_STATS(USER, 'IX_EXP_JSON_TAG');
EXEC exp_idx_bench('Q6 [Tra qua JSON tag index = waterproof] RANGE SCAN', q'[SELECT item_id FROM exp_idx_special WHERE JSON_VALUE(attrs, '$.tag' RETURNING VARCHAR2(20)) = 'waterproof']');

SELECT segment_name, ROUND(bytes / 1024, 1) AS size_kb
FROM user_segments WHERE segment_name IN ('EXP_IDX_SPECIAL', 'IX_EXP_JSON_BRAND_RAM', 'IX_EXP_JSON_TAG') ORDER BY 1;

EXIT
