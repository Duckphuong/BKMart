#!/bin/bash
# @container: mongo
# =====================================================================
# Topic 06 · Backup & Recovery · MongoDB — Kịch bản 1: mongodump / mongorestore (backup LOGIC)
# Tương đương Data Pump của Oracle: xuất toàn bộ database bkmart ra 1 file archive nén gzip,
# rồi khôi phục sang database mới bkmart_restore để đối chiếu, không đụng dữ liệu thật.
# Chạy: docker exec -i bkmart-mongo bash /opt/bkmart/topics/06-backup-recovery/mongo/01_mongodump.sh
# =====================================================================
set -e
DIR=/opt/bkmart/backups
TS=$(date -u +%Y%m%d_%H%M%SZ)   # giờ UTC (container Mongo không có múi giờ VN)
ARCHIVE=$DIR/bkmart_$TS.archive.gz
ms() { date +%s%3N; }

echo "==== 1.1 mongodump: database bkmart (bo collection thi nghiem exp_*) -> 1 file .archive.gz ===="
t0=$(ms)
mongodump --db=bkmart --excludeCollectionsWithPrefix=exp_ --gzip --archive=$ARCHIVE --quiet
t1=$(ms)
echo "Thoi gian mongodump (gzip) : $((t1 - t0)) ms"
echo "File                       : $ARCHIVE ($(du -h $ARCHIVE | cut -f1))"

rm -rf /tmp/raw_dump
t0=$(ms)
mongodump --db=bkmart --excludeCollectionsWithPrefix=exp_ --out=/tmp/raw_dump --quiet
t1=$(ms)
echo "Ban khong nen (thu muc BSON): $((t1 - t0)) ms, $(du -sh /tmp/raw_dump | cut -f1)  -> moi collection = 1 file .bson + .metadata.json (index, validator)"
ls -la /tmp/raw_dump/bkmart | awk 'NR>3 {printf "    %-36s %8s byte\n", $9, $5}'
rm -rf /tmp/raw_dump

echo
echo "==== 1.2 mongorestore sang database bkmart_restore (doi ten namespace) ===="
t0=$(ms)
mongorestore --gzip --archive=$ARCHIVE --nsFrom='bkmart.*' --nsTo='bkmart_restore.*' --drop --quiet
t1=$(ms)
echo "Thoi gian mongorestore: $((t1 - t0)) ms"

echo
echo "==== 1.3 Doi chieu ban goc vs ban khoi phuc ===="
mongosh --quiet --eval '
const a = db.getSiblingDB("bkmart"), b = db.getSiblingDB("bkmart_restore");
for (const c of ["product_details", "reviews", "carts", "activity_logs"]) {
  print(`${c.padEnd(16)} goc=${String(a[c].countDocuments()).padStart(6)}  khoi_phuc=${String(b[c].countDocuments()).padStart(6)}  index=${b[c].getIndexes().length}  validator=${b.getCollectionInfos({ name: c })[0].options.validator ? "co" : "khong"}`);
}
b.dropDatabase();
print("(Da xoa database bkmart_restore sau khi kiem tra)");'
echo
echo "Khoi phuc that su: mongorestore --gzip --archive=$ARCHIVE --drop"
