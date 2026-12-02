-- =====================================================================
-- Topic 01 · Storage · Oracle — Thí nghiệm 1: lưu thuộc tính "mỗi ngành hàng một kiểu"
--   Thiết kế A: EAV (Entity-Attribute-Value) — 1 dòng cho mỗi (sản phẩm, thuộc tính)
--   Thiết kế B: cột kiểu JSON (native JSON / OSON của Oracle 21c+)
--   Thiết kế C: mỗi ngành hàng 1 bảng riêng, thuộc tính là cột
-- So sánh với MongoDB ở mongo/01_flexible_attributes.js (CÙNG công thức sinh dữ liệu).
-- @expect-errors: ORA-01722, ORA-03302, ORA-02290 (muc 1.8 co y ghi sai kieu de minh hoa rang buoc)
-- Không tạo index phụ (chỉ PK) để so sánh công bằng — index là topic 02.
-- Chạy (user bkmart):
--   docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/01-storage/oracle/01_flexible_attributes.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF TIMING OFF
DEFINE N = 100000

-- Dọn lần chạy trước (nếu có)
BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN
            ('EXP_PRODUCTS','EXP_ATTR_EAV','EXP_PRODUCTS_JSON','EXP_LAPTOP','EXP_SHIRT','EXP_PHONE','EXP_BOOK')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/

-- Hàm đo: chạy câu lệnh 1 lần để "làm nóng" cache, sau đó chạy 5 lần và lấy trung bình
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

-- Thời gian của 1 khối lệnh (dùng cho phần nạp dữ liệu)
CREATE OR REPLACE PACKAGE exp_timer AS
  t0 TIMESTAMP;
  PROCEDURE start_; PROCEDURE stop_(p_label VARCHAR2);
END;
/
CREATE OR REPLACE PACKAGE BODY exp_timer AS
  PROCEDURE start_ IS BEGIN t0 := SYSTIMESTAMP; END;
  PROCEDURE stop_(p_label VARCHAR2) IS d INTERVAL DAY TO SECOND := SYSTIMESTAMP - t0;
  BEGIN DBMS_OUTPUT.PUT_LINE(RPAD(p_label, 48) || LPAD(TO_CHAR((EXTRACT(MINUTE FROM d) * 60 + EXTRACT(SECOND FROM d)) * 1000, 'FM999990'), 9) || ' ms'); END;
END;
/

PROMPT
PROMPT ==== 1.1 Bang chung: thong tin co ban cua &N san pham (4 nganh: laptop, shirt, phone, book) ====
CREATE TABLE exp_products (
  product_id NUMBER PRIMARY KEY,
  category   VARCHAR2(10) NOT NULL,
  name       VARCHAR2(100) NOT NULL,
  price      NUMBER(12) NOT NULL
);
INSERT /*+ APPEND */ INTO exp_products
SELECT LEVEL,
       DECODE(MOD(LEVEL, 4), 0, 'laptop', 1, 'shirt', 2, 'phone', 'book'),
       DECODE(MOD(LEVEL, 4), 0, 'Laptop ', 1, 'Áo thun ', 2, 'Điện thoại ', 'Sách ') || LEVEL,
       100000 + MOD(LEVEL * 7919, 30000) * 1000
FROM dual CONNECT BY LEVEL <= &N;
COMMIT;

-- Công thức sinh thuộc tính (j = TRUNC(id/4) để mỗi ngành vẫn đa dạng) — giống hệt bên Mongo
CREATE OR REPLACE VIEW exp_attr_src AS
SELECT product_id, category, TRUNC(product_id / 4) AS j FROM exp_products;

PROMPT
PROMPT ==== 1.2 Nap du lieu thuoc tinh vao 3 thiet ke ====
-- ---------- A. EAV ----------
CREATE TABLE exp_attr_eav (
  product_id NUMBER NOT NULL REFERENCES exp_products(product_id),
  attr_name  VARCHAR2(30) NOT NULL,
  attr_value VARCHAR2(100) NOT NULL,      -- MỌI giá trị đều phải là chuỗi
  CONSTRAINT pk_exp_attr_eav PRIMARY KEY (product_id, attr_name)
);
EXEC exp_timer.start_
INSERT /*+ APPEND */ INTO exp_attr_eav
SELECT product_id, k, v FROM (
  SELECT product_id,
         DECODE(MOD(j,5),0,'Intel Core i5',1,'Intel Core i7',2,'AMD Ryzen 5',3,'AMD Ryzen 7','Apple M4') AS cpu,
         DECODE(MOD(j,3),0,'8GB',1,'16GB','32GB') AS ram,
         DECODE(MOD(j,7),0,'256GB',1,'512GB',2,'1TB',3,'512GB',4,'256GB',5,'1TB','512GB') AS ssd,
         TO_CHAR(1.1 + MOD(j,15) / 10, 'FM0.0') AS weight_kg
  FROM exp_attr_src WHERE category = 'laptop')
UNPIVOT (v FOR k IN (cpu AS 'cpu', ram AS 'ram', ssd AS 'ssd', weight_kg AS 'weightKg'));
INSERT /*+ APPEND */ INTO exp_attr_eav
SELECT product_id, k, v FROM (
  SELECT product_id, DECODE(MOD(j,4),0,'S',1,'M',2,'L','XL') AS sz,
         DECODE(MOD(j,5),0,'Đen',1,'Trắng',2,'Xám',3,'Be','Xanh navy') AS color,
         DECODE(MOD(j,3),0,'Cotton',1,'Polyester','Cotton co giãn') AS material
  FROM exp_attr_src WHERE category = 'shirt')
UNPIVOT (v FOR k IN (sz AS 'size', color AS 'color', material AS 'material'));
INSERT /*+ APPEND */ INTO exp_attr_eav
SELECT product_id, k, v FROM (
  SELECT product_id, DECODE(MOD(j,3),0,'6GB',1,'8GB','12GB') AS ram,
         DECODE(MOD(j,5),0,'128GB',1,'256GB',2,'512GB',3,'128GB','256GB') AS storage,
         DECODE(MOD(j,2),0,'6.1 inch','6.7 inch') AS screen,
         TO_CHAR(4000 + MOD(j,20) * 100) AS battery_mah
  FROM exp_attr_src WHERE category = 'phone')
UNPIVOT (v FOR k IN (ram AS 'ram', storage AS 'storage', screen AS 'screen', battery_mah AS 'batteryMah'));
INSERT /*+ APPEND */ INTO exp_attr_eav
SELECT product_id, k, v FROM (
  SELECT product_id, 'Tác giả ' || MOD(j,500) AS author, TO_CHAR(100 + MOD(j,600)) AS pages,
         DECODE(MOD(j,2),0,'Bìa mềm','Bìa cứng') AS cover, TO_CHAR(2010 + MOD(j,17)) AS year_
  FROM exp_attr_src WHERE category = 'book')
UNPIVOT (v FOR k IN (author AS 'author', pages AS 'pages', cover AS 'cover', year_ AS 'year'));
COMMIT;
EXEC exp_timer.stop_('A. EAV: nap thuoc tinh')

-- ---------- B. Cột JSON ----------
CREATE TABLE exp_products_json (
  product_id NUMBER PRIMARY KEY REFERENCES exp_products(product_id),
  attrs      JSON NOT NULL                -- lưu nhị phân OSON, giữ kiểu số/chuỗi
);
EXEC exp_timer.start_
INSERT /*+ APPEND */ INTO exp_products_json
SELECT product_id,
       CASE category
         WHEN 'laptop' THEN JSON_OBJECT(
           'cpu' VALUE DECODE(MOD(j,5),0,'Intel Core i5',1,'Intel Core i7',2,'AMD Ryzen 5',3,'AMD Ryzen 7','Apple M4'),
           'ram' VALUE DECODE(MOD(j,3),0,'8GB',1,'16GB','32GB'),
           'ssd' VALUE DECODE(MOD(j,7),0,'256GB',1,'512GB',2,'1TB',3,'512GB',4,'256GB',5,'1TB','512GB'),
           'weightKg' VALUE 1.1 + MOD(j,15) / 10 RETURNING JSON)
         WHEN 'shirt' THEN JSON_OBJECT(
           'size' VALUE DECODE(MOD(j,4),0,'S',1,'M',2,'L','XL'),
           'color' VALUE DECODE(MOD(j,5),0,'Đen',1,'Trắng',2,'Xám',3,'Be','Xanh navy'),
           'material' VALUE DECODE(MOD(j,3),0,'Cotton',1,'Polyester','Cotton co giãn') RETURNING JSON)
         WHEN 'phone' THEN JSON_OBJECT(
           'ram' VALUE DECODE(MOD(j,3),0,'6GB',1,'8GB','12GB'),
           'storage' VALUE DECODE(MOD(j,5),0,'128GB',1,'256GB',2,'512GB',3,'128GB','256GB'),
           'screen' VALUE DECODE(MOD(j,2),0,'6.1 inch','6.7 inch'),
           'batteryMah' VALUE 4000 + MOD(j,20) * 100 RETURNING JSON)
         ELSE JSON_OBJECT(
           'author' VALUE 'Tác giả ' || MOD(j,500), 'pages' VALUE 100 + MOD(j,600),
           'cover' VALUE DECODE(MOD(j,2),0,'Bìa mềm','Bìa cứng'), 'year' VALUE 2010 + MOD(j,17) RETURNING JSON)
       END
FROM exp_attr_src;
COMMIT;
EXEC exp_timer.stop_('B. JSON: nap thuoc tinh')

-- ---------- C. Mỗi ngành 1 bảng ----------
EXEC exp_timer.start_
CREATE TABLE exp_laptop (product_id NUMBER PRIMARY KEY REFERENCES exp_products(product_id), cpu VARCHAR2(30), ram VARCHAR2(10), ssd VARCHAR2(10), weight_kg NUMBER(3,1));
CREATE TABLE exp_shirt  (product_id NUMBER PRIMARY KEY REFERENCES exp_products(product_id), sz VARCHAR2(5), color VARCHAR2(20), material VARCHAR2(30));
CREATE TABLE exp_phone  (product_id NUMBER PRIMARY KEY REFERENCES exp_products(product_id), ram VARCHAR2(10), storage VARCHAR2(10), screen VARCHAR2(10), battery_mah NUMBER(5));
CREATE TABLE exp_book   (product_id NUMBER PRIMARY KEY REFERENCES exp_products(product_id), author VARCHAR2(50), pages NUMBER(5), cover VARCHAR2(20), year_ NUMBER(4));
INSERT /*+ APPEND */ INTO exp_laptop SELECT product_id, DECODE(MOD(j,5),0,'Intel Core i5',1,'Intel Core i7',2,'AMD Ryzen 5',3,'AMD Ryzen 7','Apple M4'), DECODE(MOD(j,3),0,'8GB',1,'16GB','32GB'), DECODE(MOD(j,7),0,'256GB',1,'512GB',2,'1TB',3,'512GB',4,'256GB',5,'1TB','512GB'), 1.1 + MOD(j,15)/10 FROM exp_attr_src WHERE category='laptop';
COMMIT;
INSERT /*+ APPEND */ INTO exp_shirt SELECT product_id, DECODE(MOD(j,4),0,'S',1,'M',2,'L','XL'), DECODE(MOD(j,5),0,'Đen',1,'Trắng',2,'Xám',3,'Be','Xanh navy'), DECODE(MOD(j,3),0,'Cotton',1,'Polyester','Cotton co giãn') FROM exp_attr_src WHERE category='shirt';
COMMIT;
INSERT /*+ APPEND */ INTO exp_phone SELECT product_id, DECODE(MOD(j,3),0,'6GB',1,'8GB','12GB'), DECODE(MOD(j,5),0,'128GB',1,'256GB',2,'512GB',3,'128GB','256GB'), DECODE(MOD(j,2),0,'6.1 inch','6.7 inch'), 4000 + MOD(j,20)*100 FROM exp_attr_src WHERE category='phone';
COMMIT;
INSERT /*+ APPEND */ INTO exp_book SELECT product_id, 'Tác giả ' || MOD(j,500), 100 + MOD(j,600), DECODE(MOD(j,2),0,'Bìa mềm','Bìa cứng'), 2010 + MOD(j,17) FROM exp_attr_src WHERE category='book';
COMMIT;
EXEC exp_timer.stop_('C. Bang rieng: tao 4 bang + nap')

BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name LIKE 'EXP\_%' ESCAPE '\') LOOP
    DBMS_STATS.GATHER_TABLE_STATS(USER, t.table_name);
  END LOOP;
END;
/

PROMPT
PROMPT ==== 1.3 Dung luong (segment bang + LOB + index PK), don vi MB ====
COLUMN design FORMAT A30
SELECT design, ROUND(SUM(bytes) / 1024 / 1024, 2) AS total_mb,
       ROUND(SUM(CASE WHEN kind = 'TABLE' THEN bytes END) / 1024 / 1024, 2) AS table_mb,
       ROUND(SUM(CASE WHEN kind = 'LOB' THEN bytes END) / 1024 / 1024, 2) AS lob_mb,
       ROUND(SUM(CASE WHEN kind = 'INDEX' THEN bytes END) / 1024 / 1024, 2) AS index_mb
FROM (
  SELECT s.bytes,
         CASE WHEN s.segment_type LIKE 'LOB%' THEN 'LOB' WHEN s.segment_type LIKE 'INDEX%' THEN 'INDEX' ELSE 'TABLE' END AS kind,
         CASE COALESCE(l.table_name, i.table_name, s.segment_name)
           WHEN 'EXP_ATTR_EAV' THEN 'A. EAV'
           WHEN 'EXP_PRODUCTS_JSON' THEN 'B. JSON'
           WHEN 'EXP_LAPTOP' THEN 'C. Bang rieng (4 bang)'
           WHEN 'EXP_SHIRT'  THEN 'C. Bang rieng (4 bang)'
           WHEN 'EXP_PHONE'  THEN 'C. Bang rieng (4 bang)'
           WHEN 'EXP_BOOK'   THEN 'C. Bang rieng (4 bang)'
           WHEN 'EXP_PRODUCTS' THEN '(bang chung exp_products)'
         END AS design
  FROM user_segments s
  LEFT JOIN user_lobs l ON s.segment_name IN (l.segment_name, l.index_name)
  LEFT JOIN user_indexes i ON i.index_name = s.segment_name
)
WHERE design IS NOT NULL GROUP BY design ORDER BY design;

COLUMN table_name FORMAT A20
SELECT table_name, num_rows, blocks, avg_row_len FROM user_tables WHERE table_name LIKE 'EXP\_%' ESCAPE '\' ORDER BY table_name;

PROMPT
PROMPT ==== 1.4 Q1: laptop RAM 16GB va CPU AMD (2 dieu kien tren thuoc tinh) ====
EXEC exp_bench('A. EAV  (2 lan EXISTS vao bang EAV)', q'[SELECT p.product_id FROM exp_products p WHERE p.category = 'laptop' AND EXISTS (SELECT 1 FROM exp_attr_eav a WHERE a.product_id = p.product_id AND a.attr_name = 'ram' AND a.attr_value = '16GB') AND EXISTS (SELECT 1 FROM exp_attr_eav a WHERE a.product_id = p.product_id AND a.attr_name = 'cpu' AND a.attr_value LIKE 'AMD%')]')
EXEC exp_bench('B. JSON (JSON_VALUE)', q'[SELECT p.product_id FROM exp_products p JOIN exp_products_json j ON j.product_id = p.product_id WHERE p.category = 'laptop' AND JSON_VALUE(j.attrs, '$.ram') = '16GB' AND JSON_VALUE(j.attrs, '$.cpu') LIKE 'AMD%']')
EXEC exp_bench('B. JSON (dot notation)', q'[SELECT j.product_id FROM exp_products_json j WHERE j.attrs.ram.string() = '16GB' AND j.attrs.cpu.string() LIKE 'AMD%']')
EXEC exp_bench('C. Bang rieng exp_laptop', q'[SELECT product_id FROM exp_laptop WHERE ram = '16GB' AND cpu LIKE 'AMD%']')

PROMPT
PROMPT ==== 1.5 Q2: sach co so trang 300..400 (so sanh kieu SO) ====
EXEC exp_bench('A. EAV  (phai TO_NUMBER tu chuoi)', q'[SELECT a.product_id FROM exp_attr_eav a WHERE a.attr_name = 'pages' AND TO_NUMBER(a.attr_value) BETWEEN 300 AND 400]')
EXEC exp_bench('B. JSON (RETURNING NUMBER)', q'[SELECT j.product_id FROM exp_products_json j WHERE JSON_VALUE(j.attrs, '$.pages' RETURNING NUMBER) BETWEEN 300 AND 400]')
EXEC exp_bench('C. Bang rieng exp_book', q'[SELECT product_id FROM exp_book WHERE pages BETWEEN 300 AND 400]')

PROMPT
PROMPT ==== 1.6 Q3: lay DAY DU thuoc tinh cua 1 san pham (trang chi tiet) ====
PROMPT -- A. EAV: phai gom nhieu dong thanh 1 (JSON_OBJECTAGG / PIVOT)
SELECT product_id, JSON_OBJECTAGG(attr_name VALUE attr_value) AS attrs FROM exp_attr_eav WHERE product_id = 1000 GROUP BY product_id;
PROMPT -- B. JSON: doc thang 1 cot
SELECT product_id, JSON_SERIALIZE(attrs) AS attrs FROM exp_products_json WHERE product_id = 1000;
PROMPT -- C. Bang rieng: phai biet truoc san pham thuoc bang nao (laptop/shirt/phone/book)
SELECT * FROM exp_laptop WHERE product_id = 1000;

PROMPT
PROMPT ==== 1.7 Q4: them thuoc tinh moi "warrantyMonths" cho moi laptop (thay doi schema) ====
SET TIMING ON
PROMPT -- A. EAV: chi INSERT them dong, khong doi cau truc
INSERT INTO exp_attr_eav SELECT product_id, 'warrantyMonths', '24' FROM exp_products WHERE category = 'laptop';
COMMIT;
PROMPT -- B. JSON: JSON_TRANSFORM sua tung document, khong doi cau truc bang
UPDATE exp_products_json SET attrs = JSON_TRANSFORM(attrs, SET '$.warrantyMonths' = 24)
 WHERE product_id IN (SELECT product_id FROM exp_products WHERE category = 'laptop');
COMMIT;
PROMPT -- C. Bang rieng: phai ALTER TABLE (DDL, khoa bang trong luc thuc hien, auto COMMIT) roi moi UPDATE
ALTER TABLE exp_laptop ADD (warranty_months NUMBER(3));
UPDATE exp_laptop SET warranty_months = 24;
COMMIT;
SET TIMING OFF

PROMPT
-- Cac lenh duoi CO Y gay loi de minh hoa rang buoc -> khong dung script khi gap loi
WHENEVER SQLERROR CONTINUE
PROMPT ==== 1.8 Rang buoc du lieu: thu ghi gia tri sai kieu ====
PROMPT -- C. Bang rieng: Oracle tu chan (pages la NUMBER)
UPDATE exp_book SET pages = 'ba tram' WHERE product_id = 3;
PROMPT -- A. EAV: chap nhan het vi attr_value la chuoi -> du lieu ban
UPDATE exp_attr_eav SET attr_value = 'ba tram' WHERE product_id = 3 AND attr_name = 'pages';
SELECT 'EAV da luu: ' || attr_value AS ket_qua FROM exp_attr_eav WHERE product_id = 3 AND attr_name = 'pages';
ROLLBACK;
PROMPT -- B. JSON: mac dinh cung nhan; phai tu them CHECK constraint thi moi chan duoc
ALTER TABLE exp_products_json ADD CONSTRAINT ck_exp_json_pages
  CHECK (NOT JSON_EXISTS(attrs, '$.pages') OR JSON_VALUE(attrs, '$.pages' RETURNING NUMBER NULL ON ERROR) IS NOT NULL);
UPDATE exp_products_json SET attrs = JSON_TRANSFORM(attrs, SET '$.pages' = 'ba tram') WHERE product_id = 3;
ROLLBACK;
EXIT
