-- Xóa toàn bộ bảng của schema BKMart (dùng khi muốn tạo lại từ đầu).
-- PURGE: xóa hẳn, không vào recycle bin.
BEGIN
  FOR t IN (SELECT table_name FROM user_tables
            WHERE table_name IN ('CHECKOUT_REQUESTS','PAYMENTS','FLASH_SALE_PURCHASES','ORDER_ITEMS','FLASH_SALES',
                                 'ORDERS','VOUCHERS','PRODUCTS','CATEGORIES','SHOPS','USERS')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
END;
/
PROMPT >> 00_drop_all.sql: da xoa bang
