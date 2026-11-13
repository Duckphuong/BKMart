SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE
-- Voucher is optional in this isolated demonstration only. The application rejects invalid vouchers.
DELETE FROM exp_t03_payments;
DELETE FROM exp_t03_items;
DELETE FROM exp_t03_orders;
UPDATE exp_t03_products SET stock=10 WHERE product_id=1;
COMMIT;
BEGIN
  INSERT INTO exp_t03_orders VALUES (201, 100000, NULL);
  UPDATE exp_t03_products SET stock=stock-1 WHERE product_id=1 AND stock>=1;
  IF SQL%ROWCOUNT=0 THEN RAISE_APPLICATION_ERROR(-20001, 'OUT_OF_STOCK: Demo product A'); END IF;
  INSERT INTO exp_t03_items VALUES (201, 1, 1);
  SAVEPOINT before_optional_voucher;
  BEGIN
    UPDATE exp_t03_orders SET voucher_id=1, total=90000 WHERE order_id=201;
    UPDATE exp_t03_vouchers SET used_count=used_count+1 WHERE voucher_id=1 AND used_count<quantity;
    IF SQL%ROWCOUNT=0 THEN RAISE_APPLICATION_ERROR(-20004, 'Voucher exhausted'); END IF;
  EXCEPTION WHEN OTHERS THEN
    IF SQLCODE <> -20004 THEN RAISE; END IF;
    ROLLBACK TO before_optional_voucher;
    DBMS_OUTPUT.PUT_LINE('Voucher exhausted: rollback voucher portion, keep full-price order.');
  END;
  INSERT INTO exp_t03_payments VALUES (201, 100000);
  COMMIT;
EXCEPTION WHEN OTHERS THEN ROLLBACK; RAISE;
END;
/
SELECT o.order_id, o.total, o.voucher_id, p.amount FROM exp_t03_orders o JOIN exp_t03_payments p ON p.order_id=o.order_id WHERE o.order_id=201;
DECLARE n NUMBER; BEGIN
  SELECT COUNT(*) INTO n FROM exp_t03_orders o JOIN exp_t03_payments p ON p.order_id=o.order_id
    WHERE o.order_id=201 AND o.total=100000 AND o.voucher_id IS NULL AND p.amount=100000;
  IF n<>1 THEN RAISE_APPLICATION_ERROR(-20005, 'Savepoint assertion failed'); END IF;
  DBMS_OUTPUT.PUT_LINE('PASS: optional voucher savepoint');
END;
/
