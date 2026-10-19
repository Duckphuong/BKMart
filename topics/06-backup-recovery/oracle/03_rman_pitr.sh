#!/bin/bash
# @container: oracle
# =====================================================================
# Topic 06 · Backup & Recovery · Oracle — Kịch bản 3: RMAN (backup VẬT LÝ) + Point-in-Time Recovery
# Sự cố: chạy nhầm "DROP TABLE payments PURGE" — đã PURGE nên Flashback Drop không cứu được,
#        và bản Data Pump thì cũ hơn thời điểm sự cố.
# Cách cứu: RMAN khôi phục PDB FREEPDB1 từ bản backup vật lý rồi áp redo/archive log tới SCN ngay trước sự cố.
#
# Điều kiện: database phải ở chế độ ARCHIVELOG (lần đầu chạy script sẽ tự bật: phải SHUTDOWN/STARTUP 1 lần,
#            backend sẽ mất kết nối khoảng 1 phút).
# CẢNH BÁO: mọi thay đổi trong FREEPDB1 sau SCN được chọn đều bị mất (đó là bản chất của PITR).
# Chạy: docker exec -i bkmart-oracle bash /opt/bkmart/topics/06-backup-recovery/oracle/03_rman_pitr.sh
# =====================================================================
set -e
APP="${APP_USER:-bkmart}/${APP_USER_PASSWORD:-bkmart123}@FREEPDB1"
FRA=/opt/oracle/oradata/fra
ms() { date +%s%3N; }
sys() { sqlplus -s / as sysdba; }
val() { printf 'SET HEADING OFF FEEDBACK OFF PAGES 0\n%s\n' "$1" | sqlplus -s / as sysdba | tr -d ' \n'; }

echo "==== 3.1 Kiem tra / bat ARCHIVELOG + Fast Recovery Area ===="
if [ "$(val 'SELECT log_mode FROM v$database;')" != "ARCHIVELOG" ]; then
  mkdir -p $FRA
  echo "Database dang NOARCHIVELOG -> bat ARCHIVELOG (SHUTDOWN IMMEDIATE / STARTUP MOUNT) ..."
  sys <<EOF > /dev/null
ALTER SYSTEM SET db_recovery_file_dest_size = 10G SCOPE = BOTH;
ALTER SYSTEM SET db_recovery_file_dest = '$FRA' SCOPE = BOTH;
SHUTDOWN IMMEDIATE
STARTUP MOUNT
ALTER DATABASE ARCHIVELOG;
ALTER DATABASE OPEN;
ALTER PLUGGABLE DATABASE ALL OPEN;
ALTER PLUGGABLE DATABASE FREEPDB1 SAVE STATE;
EOF
fi
sys <<'EOF'
SET LINES 150 FEEDBACK OFF
COLUMN name FORMAT A40
SELECT log_mode FROM v$database;
SELECT name, ROUND(space_limit / 1024 / 1024 / 1024) AS limit_gb FROM v$recovery_file_dest;
EOF

echo
echo "==== 3.2 RMAN: backup toan bo database (nen) + archive log ===="
t0=$(ms)
rman target / <<'EOF' | grep -E "Starting backup|Finished backup|piece handle|^RMAN-|ORA-" | sed 's/^ *//' | head -20
CONFIGURE CONTROLFILE AUTOBACKUP ON;
CONFIGURE RETENTION POLICY TO REDUNDANCY 1;
BACKUP AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG;
EOF
t1=$(ms)
echo "Thoi gian backup RMAN: $((t1 - t0)) ms"
rman target / <<'EOF' | sed -n '/^Key *TY/,/^RMAN>/p' | grep -v '^RMAN>' | uniq | head -20
LIST BACKUP SUMMARY;
EOF
echo "Dung luong FRA: $(du -sh $FRA | cut -f1)"

echo
echo "==== 3.3 Thao tac hop le SAU backup (van phai giu lai sau khi khoi phuc) ===="
sqlplus -s "$APP" <<'EOF'
SET FEEDBACK OFF
UPDATE products SET stock = stock + 7 WHERE product_id = 1;
COMMIT;
SELECT 'products#1 stock = ' || stock AS sau_backup FROM products WHERE product_id = 1;
EOF
# Ép ghi archive log để phần redo của thao tác trên chắc chắn đã có trong archive
echo "ALTER SYSTEM ARCHIVE LOG CURRENT;" | sys > /dev/null
SCN=$(val 'SELECT current_scn FROM v$database;')
PAYMENTS_BEFORE=$(printf 'SET HEADING OFF FEEDBACK OFF PAGES 0\nSELECT COUNT(*) FROM payments;\n' | sqlplus -s "$APP" | tr -d ' \n')
echo "SCN an toan (ngay truoc su co): $SCN   |  payments = $PAYMENTS_BEFORE dong"
sleep 2

echo
echo "==== 3.4 SU CO: DROP TABLE payments PURGE ===="
sqlplus -s "$APP" <<'EOF'
SET FEEDBACK OFF
DROP TABLE payments PURGE;
SELECT COUNT(*) AS bang_payments_con_khong FROM user_tables WHERE table_name = 'PAYMENTS';
SELECT COUNT(*) AS trong_recycle_bin FROM user_recyclebin WHERE original_name = 'PAYMENTS';
EOF

echo
echo "==== 3.5 RMAN Point-in-Time Recovery cho PDB FREEPDB1 ve SCN $SCN ===="
t0=$(ms)
rman target / <<EOF | grep -E "Starting (restore|recover)|Finished (restore|recover)|media recovery complete|RMAN-|ORA-|Statement processed" | sed 's/^ *//'
ALTER PLUGGABLE DATABASE FREEPDB1 CLOSE IMMEDIATE;
RUN {
  SET UNTIL SCN $SCN;
  RESTORE PLUGGABLE DATABASE FREEPDB1;
  RECOVER PLUGGABLE DATABASE FREEPDB1;
}
ALTER PLUGGABLE DATABASE FREEPDB1 OPEN RESETLOGS;
EOF
t1=$(ms)
echo "ALTER PLUGGABLE DATABASE FREEPDB1 SAVE STATE;" | sys > /dev/null
echo "Thoi gian restore + recover: $((t1 - t0)) ms"

echo
echo "==== 3.6 Kiem tra sau khi khoi phuc ===="
sqlplus -s "$APP" <<EOF
SET FEEDBACK OFF LINES 150
SELECT 'payments = ' || COUNT(*) || ' dong (truoc su co: $PAYMENTS_BEFORE)' AS ket_qua FROM payments;
SELECT 'products#1 stock = ' || stock || ' (thao tac sau backup van con)' AS ket_qua FROM products WHERE product_id = 1;
UPDATE products SET stock = stock - 7 WHERE product_id = 1;
COMMIT;
EOF
