-- =====================================================================
-- Topic 01 · Storage · Oracle — Thí nghiệm 3: PCTFREE và row migration
-- Tình huống BKMart: đơn hàng mới tạo có note ngắn, sau đó shop/khách cập nhật thêm ghi chú dài hơn.
-- Nếu block không còn chỗ trống, Oracle phải chuyển dòng sang block khác (migrated row)
-- và để lại "con trỏ" ở block cũ -> đọc 1 dòng tốn 2 lần I/O.
-- PCTFREE = % mỗi block được chừa lại cho UPDATE làm dòng dài ra.
-- Chạy (user bkmart): ... @/opt/bkmart/topics/01-storage/oracle/03_row_migration.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF
DEFINE N = 20000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN ('EXP_MIG_P0','EXP_MIG_P10','EXP_MIG_P25','CHAINED_ROWS')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' PURGE';
  END LOOP;
END;
/
-- Bảng nhận kết quả của ANALYZE ... LIST CHAINED ROWS (cấu trúc theo $ORACLE_HOME/rdbms/admin/utlchain.sql)
CREATE TABLE chained_rows (
  owner_name VARCHAR2(128), table_name VARCHAR2(128), cluster_name VARCHAR2(128),
  partition_name VARCHAR2(128), subpartition_name VARCHAR2(128), head_rowid ROWID, analyze_timestamp DATE
);

-- Dòng ban đầu ~ 400 byte, sau UPDATE ~ 480 byte (dài thêm 20%)
CREATE TABLE exp_mig_p0  (order_id NUMBER PRIMARY KEY, note VARCHAR2(1000)) PCTFREE 0;
CREATE TABLE exp_mig_p10 (order_id NUMBER PRIMARY KEY, note VARCHAR2(1000)) PCTFREE 10;
CREATE TABLE exp_mig_p25 (order_id NUMBER PRIMARY KEY, note VARCHAR2(1000)) PCTFREE 25;
INSERT INTO exp_mig_p0  SELECT LEVEL, RPAD('Ghi chú đơn hàng ', 400, '.') FROM dual CONNECT BY LEVEL <= &N;
INSERT INTO exp_mig_p10 SELECT * FROM exp_mig_p0;
INSERT INTO exp_mig_p25 SELECT * FROM exp_mig_p0;
COMMIT;

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name LIKE 'EXP_MIG%') LOOP DBMS_STATS.GATHER_TABLE_STATS(USER, t.table_name); END LOOP;
END;
/
PROMPT
PROMPT ==== 3.1 Truoc khi UPDATE ====
COLUMN table_name FORMAT A12
SELECT table_name, pct_free, num_rows, blocks, ROUND(num_rows / blocks, 1) AS rows_per_block, avg_row_len
FROM user_tables WHERE table_name LIKE 'EXP_MIG%' ORDER BY pct_free;

PROMPT
PROMPT ==== 3.2 UPDATE: moi ghi chu dai them 80 ky tu ====
SET TIMING ON
UPDATE exp_mig_p0  SET note = RPAD(note, 480, '+');
UPDATE exp_mig_p10 SET note = RPAD(note, 480, '+');
UPDATE exp_mig_p25 SET note = RPAD(note, 480, '+');
COMMIT;
SET TIMING OFF

ANALYZE TABLE exp_mig_p0  LIST CHAINED ROWS INTO chained_rows;
ANALYZE TABLE exp_mig_p10 LIST CHAINED ROWS INTO chained_rows;
ANALYZE TABLE exp_mig_p25 LIST CHAINED ROWS INTO chained_rows;

PROMPT
PROMPT ==== 3.3 So dong bi migrate (dong bi doi sang block khac) ====
SELECT t.table_name, t.pct_free, NVL(c.migrated, 0) AS migrated_rows,
       ROUND(100 * NVL(c.migrated, 0) / &N, 1) AS pct_migrated
FROM user_tables t
LEFT JOIN (SELECT table_name, COUNT(*) AS migrated FROM chained_rows GROUP BY table_name) c ON c.table_name = t.table_name
WHERE t.table_name LIKE 'EXP_MIG%' ORDER BY t.pct_free;

PROMPT
PROMPT ==== 3.4 Hau qua: doc 2000 dong theo khoa chinh (moi dong migrate = them 1 lan doc block) ====
CREATE OR REPLACE PROCEDURE exp_read_by_pk(p_table VARCHAR2) AS
  t0 TIMESTAMP; d INTERVAL DAY TO SECOND; v VARCHAR2(1000); total NUMBER := 0;
BEGIN
  FOR r IN 1 .. 5 LOOP
    t0 := SYSTIMESTAMP;
    FOR i IN 1 .. 2000 LOOP
      EXECUTE IMMEDIATE 'SELECT note FROM ' || p_table || ' WHERE order_id = :1' INTO v USING i * 10;
    END LOOP;
    d := SYSTIMESTAMP - t0;
    total := total + (EXTRACT(MINUTE FROM d) * 60 + EXTRACT(SECOND FROM d)) * 1000;
  END LOOP;
  DBMS_OUTPUT.PUT_LINE(RPAD(p_table, 14) || ' 2000 lan doc theo PK: avg=' || TO_CHAR(total / 5, 'FM9990.0') || ' ms');
END;
/
EXEC exp_read_by_pk('EXP_MIG_P0')
EXEC exp_read_by_pk('EXP_MIG_P10')
EXEC exp_read_by_pk('EXP_MIG_P25')

PROMPT
PROMPT ==== 3.5 Sua: ALTER TABLE ... MOVE sap xep lai dong vao block (cap nhat lai index) ====
ALTER TABLE exp_mig_p0 MOVE ONLINE;
DELETE FROM chained_rows WHERE table_name = 'EXP_MIG_P0';
ANALYZE TABLE exp_mig_p0 LIST CHAINED ROWS INTO chained_rows;
SELECT 'EXP_MIG_P0 sau MOVE: ' || COUNT(*) || ' dong migrate' AS ket_qua FROM chained_rows WHERE table_name = 'EXP_MIG_P0';
EXIT
