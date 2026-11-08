-- Xóa toàn bộ bảng/thủ tục thí nghiệm của topic 02 (tiền tố EXP_IDX_), không đụng dữ liệu ứng dụng.
SET FEEDBACK OFF SERVEROUTPUT ON
BEGIN
  FOR t IN (SELECT table_name FROM user_tables WHERE table_name LIKE 'EXP\_IDX\_%' ESCAPE '\') LOOP
    EXECUTE IMMEDIATE 'DROP TABLE ' || t.table_name || ' CASCADE CONSTRAINTS PURGE';
  END LOOP;
  FOR o IN (SELECT object_name, object_type FROM user_objects
            WHERE (object_name LIKE 'EXP\_IDX\_%' ESCAPE '\' OR object_name = 'EXP_MEASURE_WRITE')
              AND object_type IN ('PROCEDURE','PACKAGE','VIEW')) LOOP
    EXECUTE IMMEDIATE 'DROP ' || o.object_type || ' ' || o.object_name;
  END LOOP;
  DBMS_OUTPUT.PUT_LINE('Da xoa du lieu thi nghiem topic 02');
END;
/
EXIT
