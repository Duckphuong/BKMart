#!/bin/bash
# Sao lưu logic schema BKMART bằng Data Pump. Được backend gọi từ trang Admin -> Lưu trữ & sao lưu:
#   docker exec bkmart-oracle bash /opt/bkmart/oracle/backup_expdp.sh
# Dòng cuối cùng in ra: RESULT file=<tên file> size=<byte>  (backend đọc dòng này)
# File nằm ở ./backups/oracle trên máy host.
set -e
DIR=/opt/bkmart/backups
TS=$(date +%Y%m%d_%H%M%S)
DUMP=bkmart_app_$TS.dmp

sqlplus -s "system/${ORACLE_PASSWORD}@FREEPDB1" > /dev/null <<EOF
CREATE OR REPLACE DIRECTORY bk_backup AS '$DIR';
GRANT READ, WRITE ON DIRECTORY bk_backup TO ${APP_USER:-bkmart};
EOF

cat > /tmp/app_exp_$TS.par <<EOF
schemas=BKMART
directory=BK_BACKUP
dumpfile=$DUMP
logfile=bkmart_app_$TS.exp.log
exclude=TABLE:"LIKE 'EXP%'"
exclude=VIEW:"LIKE 'EXP%'"
exclude=PROCEDURE:"LIKE 'EXP%'"
exclude=PACKAGE:"LIKE 'EXP%'"
EOF

if ! expdp "${APP_USER:-bkmart}/${APP_USER_PASSWORD:-bkmart123}@FREEPDB1" parfile=/tmp/app_exp_$TS.par > /dev/null 2>&1; then
  tail -5 "$DIR/bkmart_app_$TS.exp.log" >&2
  exit 1
fi
rm -f /tmp/app_exp_$TS.par
echo "RESULT file=$DUMP size=$(stat -c %s "$DIR/$DUMP")"
