SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE
-- Each scenario starts from the same isolated fixture, including focused --file=01 reruns.
DELETE FROM exp_t03_payments;
DELETE FROM exp_t03_items;
DELETE FROM exp_t03_orders;
UPDATE exp_t03_products SET stock=10 WHERE product_id=1;
UPDATE exp_t03_products SET stock=0 WHERE product_id=2;
COMMIT;
PROMPT ==== BEFORE: 0 orders, 0 items, 0 payments, product A stock 10 ====
SELECT (SELECT COUNT(*) FROM exp_t03_orders) orders, (SELECT COUNT(*) FROM exp_t03_items) items, (SELECT COUNT(*) FROM exp_t03_payments) payments, (SELECT stock FROM exp_t03_products WHERE product_id=1) stock_a FROM dual;
-- Deliberately wrong: commit each stage, then the second product cannot be reserved.
DECLARE
  n NUMBER;
BEGIN
  INSERT INTO exp_t03_orders VALUES (101, 100000, NULL);
  COMMIT;
  UPDATE exp_t03_products SET stock = stock - 1 WHERE product_id=1 AND stock >= 1;
  INSERT INTO exp_t03_items VALUES (101, 1, 1);
  COMMIT;
  UPDATE exp_t03_products SET stock = stock - 1 WHERE product_id=2 AND stock >= 1;
  IF SQL%ROWCOUNT = 0 THEN RAISE_APPLICATION_ERROR(-20001, 'OUT_OF_STOCK: Demo product B'); END IF;
  INSERT INTO exp_t03_payments VALUES (101, 100000);
  COMMIT;
EXCEPTION WHEN OTHERS THEN
  IF SQLCODE <> -20001 THEN RAISE; END IF;
  ROLLBACK;
  DBMS_OUTPUT.PUT_LINE('Expected failure, but earlier commits remain.');
END;
/
PROMPT ==== AFTER WITHOUT TRANSACTION: orphan order/item, missing payment, stock A = 9 ====
SELECT (SELECT COUNT(*) FROM exp_t03_orders) orders, (SELECT COUNT(*) FROM exp_t03_items) items, (SELECT COUNT(*) FROM exp_t03_payments) payments, (SELECT stock FROM exp_t03_products WHERE product_id=1) stock_a FROM dual;
DECLARE n NUMBER; s NUMBER; BEGIN
  SELECT COUNT(*) INTO n FROM exp_t03_orders WHERE order_id=101;
  SELECT stock INTO s FROM exp_t03_products WHERE product_id=1;
  IF n <> 1 OR s <> 9 THEN RAISE_APPLICATION_ERROR(-20002, 'Non-atomic scenario assertion failed'); END IF;
END;
/
-- Reset the deliberately dirty experiment; never touch real ORDERS/PRODUCTS.
DELETE FROM exp_t03_items;
DELETE FROM exp_t03_orders;
UPDATE exp_t03_products SET stock=10 WHERE product_id=1;
COMMIT;
-- Correct: all stages use a single transaction and one final commit.
BEGIN
  INSERT INTO exp_t03_orders VALUES (102, 100000, NULL);
  UPDATE exp_t03_products SET stock=stock-1 WHERE product_id=1 AND stock>=1;
  INSERT INTO exp_t03_items VALUES (102, 1, 1);
  UPDATE exp_t03_products SET stock=stock-1 WHERE product_id=2 AND stock>=1;
  IF SQL%ROWCOUNT=0 THEN RAISE_APPLICATION_ERROR(-20001, 'OUT_OF_STOCK: Demo product B'); END IF;
  INSERT INTO exp_t03_payments VALUES (102, 100000);
  COMMIT;
EXCEPTION WHEN OTHERS THEN
  ROLLBACK;
  IF SQLCODE <> -20001 THEN RAISE; END IF;
  DBMS_OUTPUT.PUT_LINE('Expected stock failure; entire checkout rolled back.');
END;
/
PROMPT ==== AFTER WITH TRANSACTION: 0 orders/items/payments, stock A = 10 ====
SELECT (SELECT COUNT(*) FROM exp_t03_orders) orders, (SELECT COUNT(*) FROM exp_t03_items) items, (SELECT COUNT(*) FROM exp_t03_payments) payments, (SELECT stock FROM exp_t03_products WHERE product_id=1) stock_a FROM dual;
DECLARE n NUMBER; s NUMBER; BEGIN
  SELECT (SELECT COUNT(*) FROM exp_t03_orders)+(SELECT COUNT(*) FROM exp_t03_items)+(SELECT COUNT(*) FROM exp_t03_payments) INTO n FROM dual;
  SELECT stock INTO s FROM exp_t03_products WHERE product_id=1;
  IF n <> 0 OR s <> 10 THEN RAISE_APPLICATION_ERROR(-20003, 'Rollback assertion failed'); END IF;
  DBMS_OUTPUT.PUT_LINE('PASS: checkout atomicity');
END;
/
