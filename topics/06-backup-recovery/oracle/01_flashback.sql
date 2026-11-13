-- =====================================================================
-- Topic 06 · Backup & Recovery · Oracle — Kịch bản 1: FLASHBACK (khôi phục lỗi người dùng, không cần backup)
-- Sự cố: admin chạy nhầm lệnh xóa toàn bộ đơn hàng của THÁNG NÀY.
--        Do ON DELETE CASCADE, chi tiết đơn (ORDER_ITEMS) và thanh toán (PAYMENTS) cũng mất theo.
-- Công cụ: Flashback Query (AS OF), Flashback Version Query (VERSIONS BETWEEN),
--          Flashback Table (quay ngược nhiều bảng cùng lúc), Flashback Drop (thùng rác).
-- Cơ chế: dùng dữ liệu UNDO -> chỉ quay lại được trong khoảng undo_retention (mặc định 900 giây) / dung lượng undo.
-- Chạy (user bkmart): docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/topics/06-backup-recovery/oracle/01_flashback.sql
-- =====================================================================
SET LINES 200 PAGES 200 FEEDBACK OFF SERVEROUTPUT ON VERIFY OFF
COLUMN thoi_diem FORMAT A28
VARIABLE scn NUMBER

PROMPT ==== 1.1 Truoc su co ====
SELECT (SELECT COUNT(*) FROM orders WHERE created_at >= TRUNC(SYSDATE, 'MM')) AS don_thang_nay,
       (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM order_items) AS order_items,
       (SELECT COUNT(*) FROM payments) AS payments FROM dual;

-- Ghi lại "thời điểm an toàn" (SCN = đồng hồ logic của Oracle), đợi 3 giây cho chắc ánh xạ timestamp -> SCN
EXEC :scn := TIMESTAMP_TO_SCN(SYSTIMESTAMP);
EXEC DBMS_SESSION.SLEEP(3);
SELECT :scn AS scn_an_toan, TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS') AS thoi_diem FROM dual;

PROMPT
PROMPT ==== 1.2 SU CO: xoa nham don thang nay (+ cascade) va da COMMIT ====
DELETE FROM orders WHERE created_at >= TRUNC(SYSDATE, 'MM');
COMMIT;
SELECT (SELECT COUNT(*) FROM orders WHERE created_at >= TRUNC(SYSDATE, 'MM')) AS don_thang_nay,
       (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM order_items) AS order_items,
       (SELECT COUNT(*) FROM payments) AS payments FROM dual;

PROMPT
PROMPT ==== 1.3 Flashback Query: xem du lieu TAI THOI DIEM truoc su co (chi doc, khong sua gi) ====
SELECT COUNT(*) AS don_thang_nay_as_of_scn FROM orders AS OF SCN :scn WHERE created_at >= TRUNC(SYSDATE, 'MM');
SELECT order_id, status, total FROM orders AS OF SCN :scn WHERE created_at >= TRUNC(SYSDATE, 'MM') ORDER BY order_id FETCH FIRST 3 ROWS ONLY;

PROMPT
PROMPT ==== 1.4 Flashback Version Query: lich su thay doi cua 1 don -> thay ro lenh DELETE (D) ====
COLUMN versions_operation FORMAT A4 HEADING OP
SELECT versions_startscn, versions_endscn, versions_operation, order_id, status, total
FROM orders VERSIONS BETWEEN SCN :scn AND MAXVALUE
WHERE order_id = (SELECT MIN(order_id) FROM orders AS OF SCN :scn WHERE created_at >= TRUNC(SYSDATE, 'MM'))
ORDER BY versions_startscn NULLS FIRST;

PROMPT
PROMPT ==== 1.5 Flashback Table: quay nguoc CA 3 BANG cung luc ve SCN an toan ====
ALTER TABLE orders ENABLE ROW MOVEMENT;
ALTER TABLE order_items ENABLE ROW MOVEMENT;
ALTER TABLE payments ENABLE ROW MOVEMENT;
DECLARE
  t0 TIMESTAMP := SYSTIMESTAMP; d INTERVAL DAY TO SECOND;
BEGIN
  -- FLASHBACK TABLE là DDL nên không nhận bind variable -> ghép SCN vào câu lệnh
  EXECUTE IMMEDIATE 'FLASHBACK TABLE orders, order_items, payments TO SCN ' || :scn;
  d := SYSTIMESTAMP - t0;
  DBMS_OUTPUT.PUT_LINE('FLASHBACK TABLE 3 bang: ' || TO_CHAR((EXTRACT(MINUTE FROM d) * 60 + EXTRACT(SECOND FROM d)) * 1000, 'FM99990') || ' ms');
END;
/
SELECT (SELECT COUNT(*) FROM orders WHERE created_at >= TRUNC(SYSDATE, 'MM')) AS don_thang_nay,
       (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM order_items) AS order_items,
       (SELECT COUNT(*) FROM payments) AS payments FROM dual;

PROMPT
PROMPT ==== 1.6 Flashback Drop: lay lai bang da DROP tu thung rac (recycle bin) ====
BEGIN EXECUTE IMMEDIATE 'DROP TABLE exp_bk_vouchers PURGE'; EXCEPTION WHEN OTHERS THEN NULL; END;
/
CREATE TABLE exp_bk_vouchers AS SELECT * FROM vouchers;
DROP TABLE exp_bk_vouchers;
COLUMN original_name FORMAT A18
COLUMN object_name FORMAT A32
SELECT original_name, object_name, droptime FROM user_recyclebin WHERE original_name = 'EXP_BK_VOUCHERS';
FLASHBACK TABLE exp_bk_vouchers TO BEFORE DROP;
SELECT 'Da lay lai exp_bk_vouchers: ' || COUNT(*) || ' dong' AS ket_qua FROM exp_bk_vouchers;
PROMPT -- DROP ... PURGE thi bo qua thung rac -> Flashback KHONG cuu duoc (xem kich ban 3: RMAN)
DROP TABLE exp_bk_vouchers PURGE;
EXIT
