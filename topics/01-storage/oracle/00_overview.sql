-- =====================================================================
-- Topic 01 · Storage · Oracle — Thí nghiệm 0: kiến trúc lưu trữ thực tế của BKMart
-- @run-as: system
-- Chạy bằng user SYSTEM (cần xem view DBA_*, V$*):
--   docker exec -i bkmart-oracle sqlplus -s system/BkSys#2026@FREEPDB1 @/opt/bkmart/topics/01-storage/oracle/00_overview.sql
-- =====================================================================
SET LINES 180 PAGES 200 FEEDBACK OFF VERIFY OFF
COLUMN tablespace_name FORMAT A12
COLUMN file_name FORMAT A60
COLUMN segment_name FORMAT A28
COLUMN segment_type FORMAT A14
COLUMN name FORMAT A30
COLUMN value FORMAT A20

PROMPT
PROMPT ==== 0.1 Kich thuoc block (don vi I/O nho nhat cua Oracle) ====
SELECT name, value FROM v$parameter WHERE name IN ('db_block_size', 'db_file_multiblock_read_count');

PROMPT
PROMPT ==== 0.2 Tablespace (logic) -> datafile (vat ly) cua PDB FREEPDB1 ====
SELECT t.tablespace_name, t.contents, t.extent_management, t.segment_space_management AS ssm,
       f.file_name, ROUND(f.bytes / 1024 / 1024) AS size_mb, f.autoextensible AS auto_ext
FROM dba_tablespaces t JOIN dba_data_files f ON f.tablespace_name = t.tablespace_name
ORDER BY t.tablespace_name;

PROMPT
PROMPT ==== 0.3 Schema BKMART nam o tablespace nao ====
SELECT username, default_tablespace, temporary_tablespace FROM dba_users WHERE username = 'BKMART';

PROMPT
PROMPT ==== 0.4 Segment -> extent -> block cua cac bang BKMart (sau khi seed) ====
SELECT s.segment_name, s.segment_type, s.tablespace_name, s.extents, s.blocks,
       ROUND(s.bytes / 1024, 0) AS size_kb
FROM dba_segments s
WHERE s.owner = 'BKMART'
  -- chỉ lấy bảng/index của ứng dụng, bỏ các bảng thí nghiệm EXP_* và index của chúng
  AND s.segment_name NOT LIKE 'EXP%' AND s.segment_name NOT LIKE 'BIN$%' AND s.segment_name <> 'CHAINED_ROWS'
  AND NOT EXISTS (SELECT 1 FROM dba_indexes i WHERE i.owner = s.owner AND i.index_name = s.segment_name
                  AND (i.table_name LIKE 'EXP%' OR i.table_name = 'CHAINED_ROWS'))
ORDER BY s.bytes DESC FETCH FIRST 15 ROWS ONLY;

PROMPT
PROMPT ==== 0.5 Chi tiet tung extent cua bang ORDERS (extent tang dan 64KB -> 1MB khi bang lon) ====
SELECT extent_id, file_id, block_id, blocks, ROUND(bytes / 1024) AS kb
FROM dba_extents WHERE owner = 'BKMART' AND segment_name = 'ORDERS' ORDER BY extent_id;

PROMPT
PROMPT ==== 0.6 Mat do du lieu: so dong / block, do dai dong trung binh (tu thong ke optimizer) ====
SELECT table_name, num_rows, blocks, avg_row_len, ROUND(num_rows / NULLIF(blocks, 0), 1) AS rows_per_block, pct_free
FROM dba_tables WHERE owner = 'BKMART' AND table_name IN ('USERS','PRODUCTS','ORDERS','ORDER_ITEMS','PAYMENTS')
ORDER BY num_rows DESC;

PROMPT
PROMPT ==== 0.7 ROWID: dia chi vat ly cua 1 dong = (data object, file, block, row) ====
SELECT order_id,
       ROWID AS row_id,
       DBMS_ROWID.ROWID_OBJECT(ROWID)       AS data_obj,
       DBMS_ROWID.ROWID_RELATIVE_FNO(ROWID) AS file_no,
       DBMS_ROWID.ROWID_BLOCK_NUMBER(ROWID) AS block_no,
       DBMS_ROWID.ROWID_ROW_NUMBER(ROWID)   AS row_no
FROM bkmart.orders WHERE order_id IN (1, 2, 3, 100, 1000);

PROMPT
PROMPT ==== 0.8 Cac file vat ly khac: redo log, control file ====
COLUMN member FORMAT A60
SELECT l.group#, l.bytes / 1024 / 1024 AS size_mb, l.status, f.member FROM v$log l JOIN v$logfile f ON f.group# = l.group# ORDER BY l.group#;
SELECT name AS control_file FROM v$controlfile;
EXIT
