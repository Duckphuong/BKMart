-- Only EXP_T03_* tables are created or changed. Existing application data is untouched.
-- Run through: npm run topic -- 03-transaction
SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE
BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN
    ('EXP_T03_ITEMS','EXP_T03_PAYMENTS','EXP_T03_ORDERS','EXP_T03_PRODUCTS','EXP_T03_VOUCHERS','EXP_T03_DURABILITY')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/
CREATE TABLE exp_t03_products (product_id NUMBER PRIMARY KEY, name VARCHAR2(80), stock NUMBER NOT NULL CHECK (stock >= 0));
CREATE TABLE exp_t03_vouchers (voucher_id NUMBER PRIMARY KEY, quantity NUMBER NOT NULL, used_count NUMBER DEFAULT 0 NOT NULL, CHECK (used_count BETWEEN 0 AND quantity));
CREATE TABLE exp_t03_orders (order_id NUMBER PRIMARY KEY, total NUMBER NOT NULL, voucher_id NUMBER REFERENCES exp_t03_vouchers(voucher_id));
CREATE TABLE exp_t03_items (order_id NUMBER REFERENCES exp_t03_orders(order_id), product_id NUMBER REFERENCES exp_t03_products(product_id), quantity NUMBER CHECK (quantity > 0), PRIMARY KEY(order_id, product_id));
CREATE TABLE exp_t03_payments (order_id NUMBER PRIMARY KEY REFERENCES exp_t03_orders(order_id), amount NUMBER CHECK (amount >= 0));
CREATE TABLE exp_t03_durability (marker VARCHAR2(30) PRIMARY KEY, created_at TIMESTAMP DEFAULT SYSTIMESTAMP);
INSERT INTO exp_t03_products VALUES (1, 'Demo product A', 10);
INSERT INTO exp_t03_products VALUES (2, 'Demo product B - out of stock', 0);
INSERT INTO exp_t03_vouchers VALUES (1, 0, 0);
COMMIT;
