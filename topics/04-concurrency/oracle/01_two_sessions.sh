#!/bin/bash
# @container: oracle
# =====================================================================
# Topic 04 · Concurrency control · Oracle — Kịch bản 2 SESSION THẬT chạy xen kẽ
# Mỗi kịch bản mở 2 tiến trình sqlplus song song (S1, S2); thứ tự xen kẽ được điều khiển bằng
# DBMS_SESSION.SLEEP. Dòng log có mốc thời gian để thấy rõ ai chờ ai.
#   1. Lost update khi "đọc rồi mới ghi" (READ COMMITTED)  -> bán 2 nhưng kho chỉ giảm 1
#   2. Cách sửa: UPDATE nguyên tử có điều kiện              -> không mất cập nhật
#   3. Non-repeatable read ở READ COMMITTED vs SERIALIZABLE + lỗi ORA-08177
#   4. Người đọc không bị người ghi chặn (MVCC dựa trên undo)
#   5. Deadlock ORA-00060 khi khóa 2 sản phẩm theo thứ tự ngược nhau
#   6. SELECT ... FOR UPDATE NOWAIT (ORA-00054) và SKIP LOCKED
# Chạy: npm run topic -- 04-concurrency --file=01
#   hoặc: docker exec -i bkmart-oracle bash /opt/bkmart/topics/04-concurrency/oracle/01_two_sessions.sh
# Cần chạy 00_setup.sql trước (npm run topic -- 04-concurrency tự chạy theo thứ tự).
# =====================================================================
# APP_USER / APP_USER_PASSWORD do docker-compose truyền vào container (lấy từ .env), không ghi cứng mật khẩu ở đây
APP="${APP_USER}/${APP_USER_PASSWORD}@FREEPDB1"
LOG=/tmp/bk04
mkdir -p $LOG

# Mở 1 session sqlplus chạy khối lệnh từ stdin, ghi log riêng
session() { # $1 = tên session, stdin = SQL
  { echo "SET FEEDBACK OFF SERVEROUTPUT ON LINES 200 PAGES 0 VERIFY OFF"
    echo "ALTER SESSION SET NLS_TIMESTAMP_FORMAT = 'HH24:MI:SS.FF2';"
    cat
    echo "EXIT"; } | sqlplus -s "$APP" > "$LOG/$1.log" 2>&1
}
show() { for s in "$@"; do echo "---- $s ----"; sed '/^$/d' "$LOG/$s.log"; done; }
reset_stock() {
  sqlplus -s "$APP" > /dev/null <<EOF
UPDATE exp_flash_stock SET stock = 10, version = 0;
DELETE FROM exp_flash_orders;
UPDATE exp_flash_slots SET taken_by = NULL;
COMMIT;
EXIT
EOF
}
final_state() {
  sqlplus -s "$APP" <<EOF
SET FEEDBACK OFF PAGES 100 LINES 200
COLUMN name FORMAT A22
SELECT p.product_id, p.name, p.stock AS stock_cuoi,
       (SELECT COUNT(*) FROM exp_flash_orders o WHERE o.product_id = p.product_id) AS so_don_ban_duoc
  FROM exp_flash_stock p ORDER BY p.product_id;
EXIT
EOF
}
# Hàm in kèm giờ trong PL/SQL
LOGP="CREATE OR REPLACE PROCEDURE exp_log(p VARCHAR2) IS BEGIN DBMS_OUTPUT.PUT_LINE(TO_CHAR(SYSTIMESTAMP,'HH24:MI:SS.FF2') || '  ' || p); END;
/"
sqlplus -s "$APP" > /dev/null <<EOF
$LOGP
EXIT
EOF

echo "======================================================================"
echo "==== 1. LOST UPDATE: 2 nguoi cung mua san pham 1, doc ton kho roi moi ghi"
echo "======================================================================"
reset_stock
session S1 <<'EOF' &
DECLARE v NUMBER;
BEGIN
  SELECT stock INTO v FROM exp_flash_stock WHERE product_id = 1;
  exp_log('S1 doc stock = ' || v);
  DBMS_SESSION.SLEEP(2);                          -- "xu ly thanh toan"
  UPDATE exp_flash_stock SET stock = v - 1 WHERE product_id = 1;
  INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, 'S1', 'naive');
  exp_log('S1 ghi stock = ' || (v - 1) || ', COMMIT');
  COMMIT;
END;
/
EOF
session S2 <<'EOF' &
DECLARE v NUMBER;
BEGIN
  DBMS_SESSION.SLEEP(1);
  SELECT stock INTO v FROM exp_flash_stock WHERE product_id = 1;
  exp_log('S2 doc stock = ' || v || '  (S1 chua commit -> doc ban cu, khong bi chan)');
  DBMS_SESSION.SLEEP(2);
  exp_log('S2 UPDATE ... (phai cho S1 nha khoa dong)');
  UPDATE exp_flash_stock SET stock = v - 1 WHERE product_id = 1;
  INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, 'S2', 'naive');
  exp_log('S2 ghi stock = ' || (v - 1) || ', COMMIT');
  COMMIT;
END;
/
EOF
wait
show S1 S2
final_state
echo ">> Ban duoc 2 don nhung stock chi giam 1 (10 -> 9): cap nhat cua S1 bi S2 GHI DE = LOST UPDATE."
echo

echo "======================================================================"
echo "==== 2. CACH SUA: UPDATE nguyen tu co dieu kien (stock = stock - 1 WHERE stock > 0)"
echo "======================================================================"
reset_stock
for S in S1 S2; do
session $S <<EOF &
DECLARE n NUMBER;
BEGIN
  $( [ $S = S2 ] && echo "DBMS_SESSION.SLEEP(1);" )
  exp_log('$S UPDATE ... SET stock = stock - 1 WHERE stock > 0');
  UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 1 AND stock > 0;
  n := SQL%ROWCOUNT;
  IF n = 1 THEN INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, '$S', 'conditional'); END IF;
  exp_log('$S rowcount = ' || n || ', giu khoa 2 giay roi COMMIT');
  DBMS_SESSION.SLEEP(2);
  COMMIT;
END;
/
EOF
done
wait
show S1 S2
final_state
echo ">> S2 cho S1 commit, roi Oracle DANH GIA LAI dieu kien tren ban moi nhat (write consistency): stock 10 -> 8, dung 2 don."
echo

echo "======================================================================"
echo "==== 3a. NON-REPEATABLE READ o READ COMMITTED"
echo "======================================================================"
reset_stock
session S1 <<'EOF' &
DECLARE a NUMBER; b NUMBER;
BEGIN
  SELECT stock INTO a FROM exp_flash_stock WHERE product_id = 2;
  exp_log('S1 (READ COMMITTED) lan doc 1: stock = ' || a);
  DBMS_SESSION.SLEEP(3);
  SELECT stock INTO b FROM exp_flash_stock WHERE product_id = 2;
  exp_log('S1 (READ COMMITTED) lan doc 2: stock = ' || b || CASE WHEN a <> b THEN '  <-- KHAC lan 1' END);
  COMMIT;
END;
/
EOF
session S2 <<'EOF' &
BEGIN
  DBMS_SESSION.SLEEP(1);
  UPDATE exp_flash_stock SET stock = stock - 3 WHERE product_id = 2;
  COMMIT;
  exp_log('S2 ban 3 suat san pham 2 va COMMIT');
END;
/
EOF
wait
show S1 S2
echo

echo "======================================================================"
echo "==== 3b. Cung kich ban o SERIALIZABLE: doc lap lai giong nhau, ghi de -> ORA-08177"
echo "======================================================================"
reset_stock
session S1 <<'EOF' &
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
DECLARE a NUMBER; b NUMBER;
BEGIN
  SELECT stock INTO a FROM exp_flash_stock WHERE product_id = 2;
  exp_log('S1 (SERIALIZABLE) lan doc 1: stock = ' || a);
  DBMS_SESSION.SLEEP(3);
  SELECT stock INTO b FROM exp_flash_stock WHERE product_id = 2;
  exp_log('S1 (SERIALIZABLE) lan doc 2: stock = ' || b || '  (van la snapshot luc bat dau transaction)');
  exp_log('S1 thu UPDATE dong ma S2 da sua sau khi S1 bat dau ...');
  UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 2;
  COMMIT;
EXCEPTION WHEN OTHERS THEN
  exp_log('S1 LOI: ' || SQLERRM);
  ROLLBACK;
  exp_log('S1 ROLLBACK -> ung dung phai thu lai transaction (retry)');
END;
/
EOF
session S2 <<'EOF' &
BEGIN
  DBMS_SESSION.SLEEP(1);
  UPDATE exp_flash_stock SET stock = stock - 3 WHERE product_id = 2;
  COMMIT;
  exp_log('S2 ban 3 suat san pham 2 va COMMIT');
END;
/
EOF
wait
show S1 S2
echo

echo "======================================================================"
echo "==== 4. NGUOI DOC KHONG BI NGUOI GHI CHAN (MVCC dung undo)"
echo "======================================================================"
reset_stock
session S1 <<'EOF' &
BEGIN
  UPDATE exp_flash_stock SET stock = 0 WHERE product_id = 1;
  exp_log('S1 UPDATE stock = 0 (giu khoa dong, CHUA commit trong 3 giay)');
  DBMS_SESSION.SLEEP(3);
  ROLLBACK;
  exp_log('S1 ROLLBACK');
END;
/
EOF
session S2 <<'EOF' &
DECLARE v NUMBER; t0 TIMESTAMP := SYSTIMESTAMP;
BEGIN
  DBMS_SESSION.SLEEP(1);
  exp_log('S2 SELECT stock (dong dang bi S1 khoa)...');
  SELECT stock INTO v FROM exp_flash_stock WHERE product_id = 1;
  exp_log('S2 doc duoc ngay stock = ' || v || ' (ban da commit, dung undo dung lai) - khong phai cho');
END;
/
EOF
wait
show S1 S2
echo

echo "======================================================================"
echo "==== 5. DEADLOCK: 2 gio hang cung co san pham 1 va 2, khoa theo thu tu nguoc nhau"
echo "======================================================================"
reset_stock
session S1 <<'EOF' &
BEGIN
  UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 1;
  exp_log('S1 khoa san pham 1');
  DBMS_SESSION.SLEEP(2);
  exp_log('S1 xin khoa san pham 2 ...');
  UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 2;
  exp_log('S1 da khoa ca 2, COMMIT');
  COMMIT;
EXCEPTION WHEN OTHERS THEN
  exp_log('S1 LOI: ' || SQLERRM); ROLLBACK; exp_log('S1 ROLLBACK');
END;
/
EOF
session S2 <<'EOF' &
BEGIN
  DBMS_SESSION.SLEEP(0.5);
  UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 2;
  exp_log('S2 khoa san pham 2');
  DBMS_SESSION.SLEEP(2);
  exp_log('S2 xin khoa san pham 1 ...');
  UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 1;
  exp_log('S2 da khoa ca 2, COMMIT');
  COMMIT;
EXCEPTION WHEN OTHERS THEN
  exp_log('S2 LOI: ' || SQLERRM); ROLLBACK; exp_log('S2 ROLLBACK');
END;
/
EOF
wait
show S1 S2
echo ">> Oracle tu phat hien chu trinh cho (~3 giay), huy CAU LENH cua 1 session (ORA-00060); session kia di tiep."
echo ">> Cach tranh: luon khoa san pham theo product_id TANG DAN (backend checkout sap xep truoc khi UPDATE)."
echo

echo "======================================================================"
echo "==== 6. FOR UPDATE NOWAIT va SKIP LOCKED (chia suat cho nhieu worker)"
echo "======================================================================"
reset_stock
session S1 <<'EOF' &
DECLARE CURSOR c IS SELECT slot_id FROM exp_flash_slots WHERE slot_id <= 3 FOR UPDATE;
BEGIN
  FOR r IN c LOOP UPDATE exp_flash_slots SET taken_by = 'S1' WHERE CURRENT OF c; exp_log('S1 giu slot ' || r.slot_id); END LOOP;
  DBMS_SESSION.SLEEP(3);
  COMMIT;
END;
/
EOF
session S2 <<'EOF' &
DECLARE
  e_busy EXCEPTION; PRAGMA EXCEPTION_INIT(e_busy, -54);
  v NUMBER;
  CURSOR c IS SELECT slot_id FROM exp_flash_slots WHERE taken_by IS NULL ORDER BY slot_id FOR UPDATE SKIP LOCKED;
BEGIN
  DBMS_SESSION.SLEEP(1);
  BEGIN
    SELECT slot_id INTO v FROM exp_flash_slots WHERE slot_id = 1 FOR UPDATE NOWAIT;
  EXCEPTION WHEN e_busy THEN exp_log('S2 FOR UPDATE NOWAIT slot 1 -> ' || SQLERRM);
  END;
  FOR r IN c LOOP
    UPDATE exp_flash_slots SET taken_by = 'S2' WHERE CURRENT OF c;
    exp_log('S2 (SKIP LOCKED) lay duoc slot ' || r.slot_id || ' ngay, khong cho');
  END LOOP;
  COMMIT;
END;
/
EOF
wait
show S1 S2
sqlplus -s "$APP" <<EOF
SET FEEDBACK OFF PAGES 100
SELECT slot_id, taken_by FROM exp_flash_slots ORDER BY slot_id;
EXIT
EOF
reset_stock
