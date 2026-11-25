// =====================================================================
// Topic 04 · Concurrency control · MongoDB — Thí nghiệm 2: snapshot isolation và WriteConflict
// Hai session (2 transaction) chạy xen kẽ trong cùng mongosh — đây là 2 transaction thật trên server.
// Chạy: npm run topic -- 04-concurrency --only=mongo --file=02
// =====================================================================
const DB = db.getName();
db.exp_flash_stock.drop();
db.exp_flash_stock.insertOne({ _id: 2, name: "Sạc nhanh B (flash)", qty: 10, version: 0 });

const s1 = db.getMongo().startSession();
const s2 = db.getMongo().startSession();
const c1 = s1.getDatabase(DB).exp_flash_stock;
const c2 = s2.getDatabase(DB).exp_flash_stock;
const opts = { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } };
const t = () => new Date().toISOString().slice(11, 23);

print("==== 2.1 Snapshot read: T2 không thấy thay đổi chưa commit của T1 (không dirty read) ====");
s1.startTransaction(opts);
s2.startTransaction(opts);
c1.updateOne({ _id: 2 }, { $inc: { qty: -1 } });
print(`${t()}  T1 $inc qty -1 (chưa commit)`);
print(`${t()}  T2 đọc qty = ${c2.findOne({ _id: 2 }).qty}  (vẫn là 10: đọc snapshot lúc T2 bắt đầu)`);

print("\n==== 2.2 T2 ghi cùng document mà T1 đang sửa -> WriteConflict ====");
try {
  c2.updateOne({ _id: 2 }, { $inc: { qty: -1 } });
  print("  (không có lỗi - bất thường)");
} catch (e) {
  print(`${t()}  T2 LỖI: code=${e.code} codeName=${e.codeName}`);
  print(`         errorLabels = ${JSON.stringify(e.errorLabels || [])}`);
  print("  >> MongoDB KHÔNG cho T2 chờ khóa như Oracle: báo xung đột ngay, transaction T2 bị hủy.");
}
try { s2.abortTransaction(); } catch (e) { /* đã bị server hủy */ }
s1.commitTransaction();
print(`${t()}  T1 COMMIT -> qty = ${db.exp_flash_stock.findOne({ _id: 2 }).qty}`);

print("\n==== 2.3 Ứng dụng retry khi có nhãn TransientTransactionError ====");
let attempt = 0;
for (;;) {
  attempt++;
  s2.startTransaction(opts);
  try {
    const cur = c2.findOne({ _id: 2 });
    if (cur.qty <= 0) throw new Error("Hết suất");
    c2.updateOne({ _id: 2 }, { $inc: { qty: -1 } });
    s2.commitTransaction();
    print(`${t()}  T2 thử lần ${attempt}: COMMIT thành công, qty = ${db.exp_flash_stock.findOne({ _id: 2 }).qty}`);
    break;
  } catch (e) {
    try { s2.abortTransaction(); } catch (_) { /* bỏ qua */ }
    if ((e.errorLabels || []).includes("TransientTransactionError") && attempt < 5) continue;
    throw e;
  }
}
print("  >> Driver Node (session.withTransaction) tự làm vòng retry này; backend BKMart dùng withMongoTransaction().");

print("\n==== 2.4 Đọc ngoài transaction không bị transaction đang mở chặn ====");
s1.startTransaction(opts);
c1.updateOne({ _id: 2 }, { $set: { qty: 0 } });
const t0 = Date.now();
const outside = db.exp_flash_stock.findOne({ _id: 2 }).qty;
print(`  Đọc ngoài transaction trả về qty = ${outside} sau ${Date.now() - t0} ms (bản đã commit, không chờ)`);
s1.abortTransaction();
s1.endSession(); s2.endSession();
