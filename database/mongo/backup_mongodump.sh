#!/bin/bash
# Sao lưu logic database bkmart bằng mongodump. Được backend gọi từ trang Admin -> Lưu trữ & sao lưu:
#   docker exec bkmart-mongo bash /opt/bkmart/mongo/backup_mongodump.sh
# Dòng cuối cùng in ra: RESULT file=<tên file> size=<byte>  (backend đọc dòng này)
# File nằm ở ./backups/mongo trên máy host. Tên file theo giờ UTC.
set -e
DIR=/opt/bkmart/backups
FILE=bkmart_app_$(date -u +%Y%m%d_%H%M%SZ).archive.gz
mongodump --db=bkmart --excludeCollectionsWithPrefix=exp_ --gzip --archive="$DIR/$FILE" --quiet
echo "RESULT file=$FILE size=$(stat -c %s "$DIR/$FILE")"
