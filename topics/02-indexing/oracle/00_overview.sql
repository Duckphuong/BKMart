-- =====================================================================
-- Topic 02 · Indexing · Oracle — Thí nghiệm 0: Toàn cảnh các index thực tế của BKMart
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/02-indexing/oracle/00_overview.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF VERIFY OFF SERVEROUTPUT ON SQLBLANKLINES ON
COLUMN table_name      FORMAT A22
COLUMN index_name      FORMAT A28
COLUMN index_type      FORMAT A22
COLUMN uniqueness      FORMAT A10
COLUMN columns         FORMAT A52
COLUMN segment_type    FORMAT A14

-- Thu thập thống kê mới nhất cho schema BKMART để BLEVEL, LEAF_BLOCKS, CLUSTERING_FACTOR chính xác
EXEC DBMS_STATS.GATHER_SCHEMA_STATS(ownname => USER, estimate_percent => 100, cascade => TRUE);

PROMPT
PROMPT ==== 0.1 Danh sach cac index cua ung dung BKMart (PK, UNIQUE, FK, Search) ====
SELECT i.table_name,
       i.index_name,
       i.index_type,
       i.uniqueness,
       i.blevel,
       i.leaf_blocks,
       i.distinct_keys,
       i.clustering_factor AS clust_fac
FROM user_indexes i
WHERE i.table_name NOT LIKE 'EXP\_%' ESCAPE '\'
  AND i.index_type <> 'LOB'
ORDER BY i.table_name, i.index_name;

PROMPT
PROMPT ==== 0.2 Chi tiet cot trong tung index tren bang PRODUCTS, ORDERS, ORDER_ITEMS ====
SELECT ic.table_name,
       ic.index_name,
       LISTAGG(
         ic.column_name || CASE WHEN ic.descend = 'DESC' THEN ' DESC' ELSE '' END,
         ', '
       ) WITHIN GROUP (ORDER BY ic.column_position) AS columns
FROM user_ind_columns ic
WHERE ic.table_name IN ('PRODUCTS', 'ORDERS', 'ORDER_ITEMS')
GROUP BY ic.table_name, ic.index_name
ORDER BY ic.table_name, ic.index_name;

PROMPT
PROMPT ==== 0.2b Bieu thuc cua cac Function-Based / DESC Index (USER_IND_EXPRESSIONS) ====
COLUMN column_expression FORMAT A45
SELECT table_name, index_name, column_position AS pos, column_expression
FROM user_ind_expressions
WHERE table_name IN ('PRODUCTS', 'ORDERS', 'ORDER_ITEMS')
ORDER BY table_name, index_name, column_position;

PROMPT
PROMPT ==== 0.3 So sanh dung luong TABLE vs INDEX cua ung dung BKMart ====
SELECT s.segment_type,
       COUNT(*) AS segment_count,
       SUM(s.blocks) AS total_blocks,
       ROUND(SUM(s.bytes) / 1024, 1) AS total_kb
FROM user_segments s
WHERE s.segment_name NOT LIKE 'EXP\_%' ESCAPE '\'
  AND s.segment_name NOT LIKE 'BIN$%'
  AND s.segment_type IN ('TABLE', 'INDEX')
  AND NOT EXISTS (
    SELECT 1 FROM user_indexes i
    WHERE i.index_name = s.segment_name
      AND i.table_name LIKE 'EXP\_%' ESCAPE '\'
  )
GROUP BY s.segment_type
ORDER BY s.segment_type;

EXIT
