-- =====================================================================
-- Topic 03 · Transaction · Oracle — Atomic checkout, rollback, oversell
-- Chay: npm run topic -- 03-transaction --only=oracle
--
-- An toan / lap lai duoc:
--   * Chi dung bang thi nghiem co tien to EXP_TX_.
--   * Khong sua PRODUCTS, ORDERS, ORDER_ITEMS cua ung dung.
--   * Dau script don lan chay cu; cuoi script xoa moi object thi nghiem.
-- =====================================================================
SET DEFINE OFF
SET SERVEROUTPUT ON SIZE UNLIMITED
SET FEEDBACK OFF VERIFY OFF HEADING ON LINES 200 PAGES 200
WHENEVER SQLERROR EXIT SQL.SQLCODE ROLLBACK

PROMPT ==== Topic 03 / Oracle: transaction checkout ====

-- Don cac object neu lan chay truoc bi dung giua chung.
BEGIN
  FOR t IN (
    SELECT table_name
    FROM user_tables
    WHERE table_name IN ('EXP_TX_ORDER_ITEMS', 'EXP_TX_ORDERS', 'EXP_TX_PRODUCTS')
    ORDER BY CASE table_name
      WHEN 'EXP_TX_ORDER_ITEMS' THEN 1
      WHEN 'EXP_TX_ORDERS' THEN 2
      ELSE 3
    END
  ) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/

CREATE TABLE exp_tx_products (
  product_id NUMBER       CONSTRAINT pk_exp_tx_products PRIMARY KEY,
  shop_id    NUMBER       NOT NULL,
  name       VARCHAR2(80) NOT NULL,
  stock      NUMBER(10,0) NOT NULL,
  CONSTRAINT ck_exp_tx_products_stock CHECK (stock >= 0)
);

CREATE TABLE exp_tx_orders (
  order_id NUMBER CONSTRAINT pk_exp_tx_orders PRIMARY KEY,
  shop_id  NUMBER NOT NULL,
  status   VARCHAR2(12) DEFAULT 'PENDING' NOT NULL,
  CONSTRAINT ck_exp_tx_orders_status CHECK (status IN ('PENDING', 'CONFIRMED'))
);

CREATE TABLE exp_tx_order_items (
  order_id   NUMBER NOT NULL,
  product_id NUMBER NOT NULL,
  quantity   NUMBER(6,0) NOT NULL,
  CONSTRAINT pk_exp_tx_order_items PRIMARY KEY (order_id, product_id),
  CONSTRAINT fk_exp_tx_item_order FOREIGN KEY (order_id)
    REFERENCES exp_tx_orders(order_id) ON DELETE CASCADE,
  CONSTRAINT fk_exp_tx_item_product FOREIGN KEY (product_id)
    REFERENCES exp_tx_products(product_id),
  CONSTRAINT ck_exp_tx_item_qty CHECK (quantity > 0)
);

INSERT INTO exp_tx_products (product_id, shop_id, name, stock)
VALUES (1, 10, 'San pham shop 1', 5);
INSERT INTO exp_tx_products (product_id, shop_id, name, stock)
VALUES (2, 20, 'San pham shop 2', 1);
COMMIT;

PROMPT
PROMPT ==== K1. Payment loi: ROLLBACK TO SAVEPOINT, lap 5 lan ====
DECLARE
  v_before     NUMBER;
  v_during     NUMBER;
  v_after      NUMBER;
  v_order_cnt  NUMBER;
  v_item_cnt   NUMBER;
  v_affected   PLS_INTEGER;
  v_passes     PLS_INTEGER := 0;
BEGIN
  FOR i IN 1 .. 5 LOOP
    SELECT stock INTO v_before FROM exp_tx_products WHERE product_id = 1;
    SAVEPOINT before_checkout;

    UPDATE exp_tx_products
    SET stock = stock - 3
    WHERE product_id = 1 AND stock >= 3;
    v_affected := SQL%ROWCOUNT;
    IF v_affected <> 1 THEN
      RAISE_APPLICATION_ERROR(-20001, 'K1: khong tru duoc ton kho');
    END IF;

    INSERT INTO exp_tx_orders (order_id, shop_id, status)
    VALUES (100 + i, 10, 'PENDING');
    INSERT INTO exp_tx_order_items (order_id, product_id, quantity)
    VALUES (100 + i, 1, 3);

    SELECT stock INTO v_during FROM exp_tx_products WHERE product_id = 1;

    -- Mo phong payment that bai: huy moi thay doi cua checkout.
    ROLLBACK TO before_checkout;

    SELECT stock INTO v_after FROM exp_tx_products WHERE product_id = 1;
    SELECT COUNT(*) INTO v_order_cnt FROM exp_tx_orders WHERE order_id = 100 + i;
    SELECT COUNT(*) INTO v_item_cnt FROM exp_tx_order_items WHERE order_id = 100 + i;

    IF v_before = 5 AND v_during = 2 AND v_after = 5
       AND v_order_cnt = 0 AND v_item_cnt = 0 THEN
      v_passes := v_passes + 1;
    ELSE
      RAISE_APPLICATION_ERROR(-20002, 'K1: rollback khong khoi phuc day du');
    END IF;
  END LOOP;

  DBMS_OUTPUT.PUT_LINE('K1 PASS: ' || v_passes || '/5 lan; stock truoc/trong/sau = '
    || v_before || '/' || v_during || '/' || v_after || '; orders sau rollback = ' || v_order_cnt);
END;
/

PROMPT
PROMPT ==== K2. Checkout thanh cong: COMMIT tat ca bang ====
DECLARE
  v_affected  PLS_INTEGER;
  v_stock     NUMBER;
  v_orders    NUMBER;
  v_items     NUMBER;
BEGIN
  UPDATE exp_tx_products
  SET stock = stock - 3
  WHERE product_id = 1 AND stock >= 3;
  v_affected := SQL%ROWCOUNT;
  IF v_affected <> 1 THEN
    RAISE_APPLICATION_ERROR(-20003, 'K2: khong du ton kho');
  END IF;

  INSERT INTO exp_tx_orders (order_id, shop_id, status)
  VALUES (201, 10, 'PENDING');
  INSERT INTO exp_tx_order_items (order_id, product_id, quantity)
  VALUES (201, 1, 3);
  COMMIT;

  SELECT stock INTO v_stock FROM exp_tx_products WHERE product_id = 1;
  SELECT COUNT(*) INTO v_orders FROM exp_tx_orders WHERE order_id = 201;
  SELECT COUNT(*) INTO v_items FROM exp_tx_order_items WHERE order_id = 201;

  IF v_stock <> 2 OR v_orders <> 1 OR v_items <> 1 THEN
    RAISE_APPLICATION_ERROR(-20004, 'K2: COMMIT thieu mot phan');
  END IF;
  DBMS_OUTPUT.PUT_LINE('K2 PASS: stock = ' || v_stock || '; orders = ' || v_orders
    || '; order_items = ' || v_items);
EXCEPTION
  WHEN OTHERS THEN
    ROLLBACK;
    RAISE;
END;
/

PROMPT
PROMPT ==== K3. Atomic conditional UPDATE chan oversell ====
DECLARE
  v_affected PLS_INTEGER;
  v_stock    NUMBER;
BEGIN
  SAVEPOINT before_oversell;
  UPDATE exp_tx_products
  SET stock = stock - 99
  WHERE product_id = 1 AND stock >= 99;
  v_affected := SQL%ROWCOUNT;
  ROLLBACK TO before_oversell;

  SELECT stock INTO v_stock FROM exp_tx_products WHERE product_id = 1;
  IF v_affected <> 0 OR v_stock <> 2 THEN
    RAISE_APPLICATION_ERROR(-20005, 'K3: oversell khong bi chan');
  END IF;
  DBMS_OUTPUT.PUT_LINE('K3 PASS: rowsAffected = ' || v_affected || '; stock van = ' || v_stock);
END;
/

PROMPT
PROMPT ==== K4. Nhieu shop: mot shop het hang thi rollback ca checkout ====
DECLARE
  v_shop1_rows PLS_INTEGER;
  v_shop2_rows PLS_INTEGER;
  v_stock1     NUMBER;
  v_orders     NUMBER;
BEGIN
  SAVEPOINT whole_checkout;

  UPDATE exp_tx_products
  SET stock = stock - 1
  WHERE product_id = 1 AND stock >= 1;
  v_shop1_rows := SQL%ROWCOUNT;
  INSERT INTO exp_tx_orders (order_id, shop_id, status)
  VALUES (301, 10, 'PENDING');
  INSERT INTO exp_tx_order_items (order_id, product_id, quantity)
  VALUES (301, 1, 1);

  -- Shop 2 chi con 1, nhung checkout yeu cau 2.
  UPDATE exp_tx_products
  SET stock = stock - 2
  WHERE product_id = 2 AND stock >= 2;
  v_shop2_rows := SQL%ROWCOUNT;

  IF v_shop1_rows <> 1 OR v_shop2_rows <> 0 THEN
    RAISE_APPLICATION_ERROR(-20006, 'K4: trang thai kho khong dung de thu rollback');
  END IF;

  -- Service phai rollback ca checkout, khong commit rieng shop 1.
  ROLLBACK TO whole_checkout;

  SELECT stock INTO v_stock1 FROM exp_tx_products WHERE product_id = 1;
  SELECT COUNT(*) INTO v_orders FROM exp_tx_orders WHERE order_id = 301;
  IF v_stock1 <> 2 OR v_orders <> 0 THEN
    RAISE_APPLICATION_ERROR(-20007, 'K4: da luu thanh cong mot phan');
  END IF;
  DBMS_OUTPUT.PUT_LINE('K4 PASS: shop1 stock van = ' || v_stock1
    || '; shop2 rowsAffected = ' || v_shop2_rows || '; order 301 = ' || v_orders);
END;
/

PROMPT
PROMPT ==== Don dep ====
BEGIN
  EXECUTE IMMEDIATE 'DROP TABLE exp_tx_order_items CASCADE CONSTRAINTS PURGE';
  EXECUTE IMMEDIATE 'DROP TABLE exp_tx_orders CASCADE CONSTRAINTS PURGE';
  EXECUTE IMMEDIATE 'DROP TABLE exp_tx_products CASCADE CONSTRAINTS PURGE';
END;
/

DECLARE
  v_left NUMBER;
BEGIN
  SELECT COUNT(*) INTO v_left
  FROM user_objects
  WHERE object_name LIKE 'EXP\_TX\_%' ESCAPE '\';
  IF v_left <> 0 THEN
    RAISE_APPLICATION_ERROR(-20008, 'Cleanup con ' || v_left || ' object');
  END IF;
  DBMS_OUTPUT.PUT_LINE('CLEANUP PASS: con 0 object EXP_TX_%');
END;
/

PROMPT ==== Tat ca assertion da PASS ====
EXIT
