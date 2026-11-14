// =====================================================================
// Topic 04 · Concurrency control · MongoDB — Thí nghiệm 1: oversell và update nguyên tử có điều kiện
// mongosh chạy 1 luồng, nên ở đây mô phỏng 20 người mua XEN KẼ đúng kiểu race condition:
// tất cả đọc tồn kho trước, rồi mới lần lượt ghi. Bản chạy song song thật (200 request) ở load/oversell-bench.mjs.
// Chạy: npm run topic -- 04-concurrency --only=mongo --file=01
//   hoặc: docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/04-concurrency/mongo/01_oversell_and_atomic.js
// =====================================================================
const stock = db.exp_flash_stock;
const orders = db.exp_flash_orders;
const BUYERS = 20, QTY = 10;

function reset() {
  stock.drop(); orders.drop();
  stock.insertOne({ _id: 1, name: "Tai nghe A (flash)", qty: QTY, version: 0 });
}
const state = (label) => {
  const s = stock.findOne({ _id: 1 });
  print(`  ${label.padEnd(36)} qty cuối = ${String(s.qty).padStart(3)} | số đơn = ${orders.countDocuments()} | suất ban đầu = ${QTY}`);
};

print(`==== 1.1 KHÔNG kiểm soát: ${BUYERS} người cùng đọc qty rồi mới ghi ($set qty = đã đọc - 1) ====`);
reset();
const seen = [];
for (let i = 0; i < BUYERS; i++) seen.push(stock.findOne({ _id: 1 }).qty);        // ai cũng đọc thấy qty = 10
for (let i = 0; i < BUYERS; i++) {
  if (seen[i] > 0) {                                                                // ai cũng nghĩ còn hàng
    stock.updateOne({ _id: 1 }, { $set: { qty: seen[i] - 1 } });
    orders.insertOne({ productId: 1, buyer: `u${i}`, strategy: "naive" });
  }
}
state("read-then-write:");
print("  >> OVERSELL: bán 20 đơn cho 10 suất, và qty còn ghi đè thành 9 (lost update).");

print(`\n==== 1.2 Update nguyên tử CÓ ĐIỀU KIỆN: findOneAndUpdate({ qty: { $gt: 0 } }, { $inc: { qty: -1 } }) ====`);
reset();
let ok = 0;
for (let i = 0; i < BUYERS; i++) {
  const r = stock.findOneAndUpdate({ _id: 1, qty: { $gt: 0 } }, { $inc: { qty: -1 } }, { returnDocument: "after" });
  if (r) { ok++; orders.insertOne({ productId: 1, buyer: `u${i}`, strategy: "conditional" }); }
}
state("conditional $inc:");
print(`  >> ${ok} người mua được, ${BUYERS - ok} người nhận "hết suất". Điều kiện và phép ghi nằm trong 1 thao tác`);
print("     trên 1 document -> WiredTiger đảm bảo nguyên tử, không cần transaction hay khóa tường minh.");

print(`\n==== 1.3 Optimistic locking bằng trường version (đọc -> ghi kèm điều kiện version, sai thì thử lại) ====`);
reset();
let retries = 0, okVer = 0;
const snaps = [];
for (let i = 0; i < BUYERS; i++) snaps.push(stock.findOne({ _id: 1 }));           // mọi người cùng đọc version 0
for (let i = 0; i < BUYERS; i++) {
  let snap = snaps[i];
  for (;;) {
    if (snap.qty <= 0) break;
    const r = stock.updateOne({ _id: 1, version: snap.version }, { $set: { qty: snap.qty - 1 }, $inc: { version: 1 } });
    if (r.modifiedCount === 1) { okVer++; orders.insertOne({ productId: 1, buyer: `u${i}`, strategy: "optimistic" }); break; }
    retries++;                                                                      // có người ghi trước -> đọc lại
    snap = stock.findOne({ _id: 1 });
  }
}
state("optimistic version:");
print(`  >> ${okVer} đơn, ${retries} lần phải thử lại do version đã đổi (xung đột được phát hiện, không mất cập nhật).`);

print("\n==== 1.4 MongoDB có 'khóa bi quan' kiểu SELECT ... FOR UPDATE không? ====");
print("  Không có lệnh tương đương. Trong transaction, lệnh GHI đầu tiên lên document mới giữ quyền ghi;");
print("  người thứ 2 ghi cùng document sẽ nhận WriteConflict ngay (không xếp hàng chờ như Oracle) -> xem 02_write_conflict.js.");
