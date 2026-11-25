-- Dọn bảng thí nghiệm của topic 04. Chạy: npm run topic -- 04-concurrency --cleanup --file=99
SET FEEDBACK OFF SERVEROUTPUT ON
BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name IN ('EXP_FLASH_ORDERS','EXP_FLASH_STOCK','EXP_FLASH_SLOTS')) LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' PURGE';
    DBMS_OUTPUT.PUT_LINE('drop ' || t.table_name);
  END LOOP;
  FOR p IN (SELECT object_name FROM user_objects WHERE object_name = 'EXP_LOG' AND object_type = 'PROCEDURE') LOOP
    EXECUTE IMMEDIATE 'DROP PROCEDURE exp_log';
  END LOOP;
END;
/
