#!/bin/bash
# @container: oracle
# =====================================================================
# Topic 06 · Backup & Recovery · Oracle — Kịch bản 2: Data Pump (backup LOGIC)
# expdp xuất schema BKMART (bảng + dữ liệu + index + ràng buộc + trigger) ra file .dmp,
# impdp khôi phục sang schema mới BKMART_RESTORE để kiểm tra mà không đụng dữ liệu thật.
# File backup nằm ở ./backups/oracle trên máy host.
# Chạy: docker exec -i bkmart-oracle bash /opt/bkmart/topics/06-backup-recovery/oracle/02_datapump.sh
# Biến môi trường có sẵn trong container (gvenzl): ORACLE_PASSWORD (SYS/SYSTEM), APP_USER, APP_USER_PASSWORD
# =====================================================================
set -e
DIR=/opt/bkmart/backups
TS=$(date +%Y%m%d_%H%M%S)
DUMP=bkmart_$TS.dmp
SYS="system/${ORACLE_PASSWORD}@FREEPDB1"
APP="${APP_USER:-bkmart}/${APP_USER_PASSWORD:-bkmart123}@FREEPDB1"
ms() { date +%s%3N; }

echo "==== 2.1 Tao DIRECTORY object tro toi thu muc backup (can quyen SYSTEM) ===="
sqlplus -s "$SYS" <<EOF
SET FEEDBACK OFF
CREATE OR REPLACE DIRECTORY bk_backup AS '$DIR';
GRANT READ, WRITE ON DIRECTORY bk_backup TO ${APP_USER:-bkmart};
SELECT directory_name, directory_path FROM dba_directories WHERE directory_name = 'BK_BACKUP';
EOF

echo
echo "==== 2.2 expdp: xuat schema BKMART (bo qua bang thi nghiem EXP_*) ===="
cat > /tmp/exp_$TS.par <<EOF
schemas=BKMART
directory=BK_BACKUP
dumpfile=$DUMP
logfile=bkmart_$TS.exp.log
exclude=TABLE:"LIKE 'EXP%'"
exclude=VIEW:"LIKE 'EXP%'"
exclude=PROCEDURE:"LIKE 'EXP%'"
exclude=PACKAGE:"LIKE 'EXP%'"
EOF
t0=$(ms)
expdp "$APP" parfile=/tmp/exp_$TS.par > /dev/null 2>&1 || { tail -20 $DIR/bkmart_$TS.exp.log; exit 1; }
t1=$(ms)
echo "Thoi gian expdp : $((t1 - t0)) ms"
echo "File            : $DIR/$DUMP ($(du -h $DIR/$DUMP | cut -f1))"
grep -E "exported \"BKMART\"\.\"(ORDERS|ORDER_ITEMS|PRODUCTS|USERS|PAYMENTS)\"" $DIR/bkmart_$TS.exp.log | sed 's/^\. *//'
grep -E "successfully completed|completed with" $DIR/bkmart_$TS.exp.log

echo
echo "==== 2.3 impdp: khoi phuc sang schema moi BKMART_RESTORE (REMAP_SCHEMA) ===="
sqlplus -s "$SYS" <<EOF > /dev/null
BEGIN EXECUTE IMMEDIATE 'DROP USER bkmart_restore CASCADE'; EXCEPTION WHEN OTHERS THEN NULL; END;
/
CREATE USER bkmart_restore IDENTIFIED BY restore123 QUOTA UNLIMITED ON users;
EOF
t0=$(ms)
impdp "$SYS" directory=BK_BACKUP dumpfile=$DUMP logfile=bkmart_$TS.imp.log \
  remap_schema=BKMART:BKMART_RESTORE transform=disable_archive_logging:Y > /dev/null 2>&1 || true
t1=$(ms)
echo "Thoi gian impdp : $((t1 - t0)) ms"
grep -E "successfully completed|completed with" $DIR/bkmart_$TS.imp.log

echo
echo "==== 2.4 Doi chieu so dong: ban goc vs ban khoi phuc ===="
sqlplus -s "$SYS" <<'EOF'
SET LINES 150 PAGES 50 FEEDBACK OFF
COLUMN bang FORMAT A14
SELECT 'USERS' bang, (SELECT COUNT(*) FROM bkmart.users) goc, (SELECT COUNT(*) FROM bkmart_restore.users) khoi_phuc FROM dual UNION ALL
SELECT 'PRODUCTS', (SELECT COUNT(*) FROM bkmart.products), (SELECT COUNT(*) FROM bkmart_restore.products) FROM dual UNION ALL
SELECT 'ORDERS', (SELECT COUNT(*) FROM bkmart.orders), (SELECT COUNT(*) FROM bkmart_restore.orders) FROM dual UNION ALL
SELECT 'ORDER_ITEMS', (SELECT COUNT(*) FROM bkmart.order_items), (SELECT COUNT(*) FROM bkmart_restore.order_items) FROM dual UNION ALL
SELECT 'PAYMENTS', (SELECT COUNT(*) FROM bkmart.payments), (SELECT COUNT(*) FROM bkmart_restore.payments) FROM dual;
SELECT 'Rang buoc/index/trigger cung duoc khoi phuc: ' ||
       (SELECT COUNT(*) FROM dba_constraints WHERE owner = 'BKMART_RESTORE') || ' constraint, ' ||
       (SELECT COUNT(*) FROM dba_indexes WHERE owner = 'BKMART_RESTORE') || ' index, ' ||
       (SELECT COUNT(*) FROM dba_triggers WHERE owner = 'BKMART_RESTORE') || ' trigger' AS ket_qua FROM dual;
DROP USER bkmart_restore CASCADE;
EOF
echo "(Da xoa schema BKMART_RESTORE sau khi kiem tra)"
echo
echo "Khoi phuc that su (de len schema BKMART):"
echo "  impdp system/... directory=BK_BACKUP dumpfile=$DUMP table_exists_action=REPLACE"
