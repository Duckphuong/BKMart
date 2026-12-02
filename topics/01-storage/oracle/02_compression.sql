-- =====================================================================
-- Topic 01 · Storage · Oracle — Thí nghiệm 2: nén bảng (table compression)
-- 200.000 dòng (product_id, name, description ~ 250 ký tự, lot_code ngẫu nhiên).
-- Mô tả sinh từ 60 mẫu (5 thương hiệu x 3 mức bảo hành x 4 ngành) — giống thực tế: shop dùng chung đoạn mô tả mẫu.
--
-- Oracle nén theo BLOCK: giá trị lặp lại TRONG CÙNG 1 BLOCK được lưu 1 lần vào "symbol table" của block.
-- => Hiệu quả phụ thuộc thứ tự nạp: dữ liệu giống nhau nằm cạnh nhau thì nén tốt.
--   NOCOMPRESS / BASIC (chỉ nén khi nạp hàng loạt) / ADVANCED (nén cả DML thường - OLTP)
--   x  {nạp theo thứ tự id, nạp có ORDER BY description}
-- So sánh với MongoDB: mongo/02_compression.js (none / snappy / zlib / zstd)
-- @expect-errors: ORA-64307 (HCC chi co tren Exadata, co y chay de chung minh)
-- Chạy (user bkmart): ... @/opt/bkmart/topics/01-storage/oracle/02_compression.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF
DEFINE N = 200000

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name LIKE 'EXP_DESC%') LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' PURGE';
  END LOOP;
END;
/

PROMPT ==== 2.1 Sinh du lieu nguon ====
CREATE TABLE exp_desc_src NOCOMPRESS AS
SELECT LEVEL AS product_id,
       DECODE(MOD(LEVEL,4),0,'Laptop ',1,'Áo thun ',2,'Điện thoại ','Sách ') || DECODE(MOD(LEVEL,5),0,'ASUS',1,'Dell',2,'Coolmate',3,'Samsung','Nhã Nam') || ' ' || LEVEL AS name,
       DECODE(MOD(LEVEL,5),0,'ASUS',1,'Dell',2,'Coolmate',3,'Samsung','Nhã Nam') || ' - sản phẩm chính hãng, bảo hành ' || (6 + MOD(LEVEL,3) * 6) || ' tháng. '
       || DECODE(MOD(LEVEL,4),0,'Cấu hình mạnh, phù hợp sinh viên và dân văn phòng. ',1,'Chất liệu cotton thoáng mát, form rộng dễ mặc. ',2,'Màn hình sắc nét, pin trâu dùng cả ngày. ','Sách in đẹp, giấy dày, không lóa mắt. ')
       || 'Giao hàng toàn quốc, đổi trả trong 7 ngày nếu lỗi do nhà sản xuất. Shop cam kết hàng giống mô tả.' AS description,
       DBMS_RANDOM.STRING('X', 12) AS lot_code
FROM dual CONNECT BY LEVEL <= &N;

PROMPT ==== 2.2 Tao cac ban sao (CTAS = nap hang loat / direct-path) ====
SET TIMING ON
CREATE TABLE exp_desc_none       NOCOMPRESS                  AS SELECT * FROM exp_desc_src;
CREATE TABLE exp_desc_basic      ROW STORE COMPRESS BASIC    AS SELECT * FROM exp_desc_src;
CREATE TABLE exp_desc_adv        ROW STORE COMPRESS ADVANCED AS SELECT * FROM exp_desc_src;
CREATE TABLE exp_desc_basic_sort ROW STORE COMPRESS BASIC    AS SELECT * FROM exp_desc_src ORDER BY description;
CREATE TABLE exp_desc_adv_sort   ROW STORE COMPRESS ADVANCED AS SELECT * FROM exp_desc_src ORDER BY description;
SET TIMING OFF
PROMPT -- Nen theo cot (Hybrid Columnar Compression) chi co tren Exadata / storage cua Oracle:
-- Lenh nay CO Y loi tren may khong phai Exadata (ORA-64307) -> tam cho phep loi
WHENEVER SQLERROR CONTINUE
CREATE TABLE exp_desc_hcc COLUMN STORE COMPRESS FOR QUERY LOW AS SELECT * FROM exp_desc_src;
WHENEVER SQLERROR EXIT SQL.SQLCODE

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name LIKE 'EXP_DESC%') LOOP
    DBMS_STATS.GATHER_TABLE_STATS(USER, t.table_name);
  END LOOP;
END;
/

PROMPT
PROMPT ==== 2.3 Dung luong sau khi nap ====
COLUMN table_name FORMAT A20
COLUMN compression FORMAT A10
COLUMN compress_for FORMAT A12
SELECT t.table_name, t.compression, t.compress_for, t.blocks,
       ROUND(s.bytes / 1024 / 1024, 1) AS size_mb,
       ROUND(100 * s.bytes / (SELECT bytes FROM user_segments WHERE segment_name = 'EXP_DESC_NONE'), 1) AS pct_of_none
FROM user_tables t JOIN user_segments s ON s.segment_name = t.table_name
WHERE t.table_name LIKE 'EXP_DESC%' AND t.table_name <> 'EXP_DESC_SRC' ORDER BY s.bytes DESC, t.table_name;

PROMPT
PROMPT ==== 2.4 Doc toan bang (full scan): bang nho hon -> it block phai doc hon, nhung ton CPU giai nen ====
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
EXEC exp_bench('NOCOMPRESS', q'[SELECT product_id FROM exp_desc_none WHERE description LIKE '%bảo hành 12%']')
EXEC exp_bench('BASIC (khong sap xep)', q'[SELECT product_id FROM exp_desc_basic WHERE description LIKE '%bảo hành 12%']')
EXEC exp_bench('BASIC (ORDER BY description)', q'[SELECT product_id FROM exp_desc_basic_sort WHERE description LIKE '%bảo hành 12%']')
EXEC exp_bench('ADVANCED (ORDER BY description)', q'[SELECT product_id FROM exp_desc_adv_sort WHERE description LIKE '%bảo hành 12%']')

PROMPT
PROMPT ==== 2.5 UPDATE thuong (khong phai nap hang loat) tren 1/2 so dong ====
PROMPT -- BASIC: dong bi sua duoc ghi lai o dang KHONG nen -> bang phinh ra. ADVANCED: Oracle nen lai block khi day.
SET TIMING ON
UPDATE exp_desc_basic_sort SET lot_code = LOWER(lot_code) WHERE MOD(product_id, 2) = 0;
UPDATE exp_desc_adv_sort   SET lot_code = LOWER(lot_code) WHERE MOD(product_id, 2) = 0;
COMMIT;
SET TIMING OFF
SELECT segment_name AS table_name, ROUND(bytes / 1024 / 1024, 1) AS size_mb_sau_update
FROM user_segments WHERE segment_name IN ('EXP_DESC_BASIC_SORT','EXP_DESC_ADV_SORT') ORDER BY 1;
EXIT
