#!/bin/bash
# @container: mongo
# =====================================================================
# Topic 06 · Backup & Recovery · MongoDB — Kịch bản 2: Point-in-Time Recovery bằng OPLOG
# (tương đương RMAN + archive log của Oracle)
#
# Oplog (local.oplog.rs) là nhật ký mọi thao tác ghi của replica set. Quy trình:
#   B1. Backup đầy đủ kèm oplog (mongodump --oplog)          -> thời điểm T0
#   B2. Ứng dụng tiếp tục chạy: có thêm review hợp lệ        -> phải GIỮ LẠI
#   B3. SỰ CỐ: xóa nhầm toàn bộ collection reviews           -> phải BỎ
#   B4. Tìm đúng timestamp của lệnh xóa trong oplog
#   B5. Trích oplog từ T0 tới hiện tại
#   B6. Khôi phục reviews từ bản backup B1
#   B7. Phát lại oplog tới NGAY TRƯỚC lệnh xóa (--oplogLimit)
# Chạy: docker exec -i bkmart-mongo bash /opt/bkmart/topics/06-backup-recovery/mongo/02_pitr_oplog.sh
# =====================================================================
set -e
W=/tmp/pitr
rm -rf $W && mkdir -p $W/replay
q() { mongosh bkmart --quiet --eval "$1"; }
ms() { date +%s%3N; }

BEFORE=$(q 'print(db.reviews.countDocuments())')
echo "reviews hien co: $BEFORE"

echo
echo "==== B1. Backup day du kem oplog (toan bo instance) ===="
T0=$(q 'const t = db.adminCommand({ ping: 1 }).operationTime; print(t.t + "," + t.i)')
t0=$(ms)
mongodump --oplog --gzip --archive=$W/base.archive.gz --quiet
echo "T0 = Timestamp($T0)   thoi gian: $(( $(ms) - t0 )) ms   kich thuoc: $(du -h $W/base.archive.gz | cut -f1)"

echo
echo "==== B2. Sau backup: 50 review moi hop le ===="
q 'db.reviews.insertMany(Array.from({ length: 50 }, (_, i) => ({ productId: 1 + i, orderId: 990000 + i, userId: 1, userName: "Khach PITR", rating: 5, comment: "Review viet SAU luc backup", images: [], createdAt: new Date() }))); print("reviews = " + db.reviews.countDocuments())'
sleep 1

echo
echo "==== B3. SU CO: db.reviews.deleteMany({}) ===="
q 'const r = db.reviews.deleteMany({}); print("da xoa " + r.deletedCount + " review, con lai = " + db.reviews.countDocuments())'

echo
echo "==== B4. Tim lenh xoa dau tien trong oplog (sau T0) ===="
# MongoDB 7 gom nhiều lệnh xóa thành 1 entry "applyOps" (batched multi-delete), nên tìm cả 2 dạng
ACC=$(q "
const [t, i] = '$T0'.split(',').map(Number);
const e = db.getSiblingDB('local').oplog.rs.find({
  ts: { \$gt: Timestamp({ t, i }) },
  \$or: [ { ns: 'bkmart.reviews', op: 'd' }, { op: 'c', 'o.applyOps.ns': 'bkmart.reviews' } ]
}).sort({ \$natural: 1 }).limit(1).next();
print(e.ts.t + ':' + e.ts.i + '|' + e.op + '|' + (e.o.applyOps ? e.o.applyOps.length + ' lenh xoa gom trong applyOps' : 'delete don le') + '|' + e.wall.toISOString())")
ACC_TS=${ACC%%|*}
echo "Lenh xoa nhan duoc: ts=$ACC_TS  (${ACC#*|})"

echo
echo "==== B5. Trich oplog tu T0 ===="
mongodump -d local -c oplog.rs --query "{\"ts\":{\"\$gt\":{\"\$timestamp\":{\"t\":${T0%,*},\"i\":${T0#*,}}}}}" -o $W/oplogdump --quiet
mv $W/oplogdump/local/oplog.rs.bson $W/replay/oplog.bson
echo "So entry oplog trich duoc: $(bsondump --quiet $W/replay/oplog.bson | wc -l)"

echo
echo "==== B6 + B7. Khoi phuc reviews tu backup roi phat lai oplog toi truoc lenh xoa ===="
t0=$(ms)
mongorestore --gzip --archive=$W/base.archive.gz --nsInclude='bkmart.reviews' --drop --quiet
AFTER_BASE=$(q 'print(db.reviews.countDocuments())')
mongorestore --oplogReplay --oplogLimit=$ACC_TS $W/replay --quiet
echo "Thoi gian khoi phuc: $(( $(ms) - t0 )) ms"
echo "Sau B6 (chi backup)      : $AFTER_BASE review"
q "print('Sau B7 (backup + oplog)  : ' + db.reviews.countDocuments() + ' review   (truoc su co: $BEFORE + 50 moi)'); print('Review viet sau backup con: ' + db.reviews.countDocuments({ orderId: { \$gte: 990000 } }) + '/50')"

# Dọn: bỏ 50 review thử nghiệm để dữ liệu ứng dụng trở về như cũ
q 'db.reviews.deleteMany({ orderId: { $gte: 990000 } }); print("(Da xoa 50 review thu nghiem, reviews = " + db.reviews.countDocuments() + ")")'
rm -rf $W
