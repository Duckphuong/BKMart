// =====================================================================
// Topic 02 · Indexing · MongoDB — Thí nghiệm 3: Chi phí ghi (Write Overhead)
// Đo thời gian INSERT 100.000 document & UPDATE 20.000 document khi collection
// có 0, 3 và 6 index phụ (cùng kịch bản với oracle/03_write_overhead.sql).
// Chạy:
//   docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/02-indexing/mongo/03_write_overhead.js
// =====================================================================
const N = 100000;
const KB = (b) => (b / 1024).toFixed(1);

// Chuẩn bị sẵn 10 lô (mỗi lô 10.000 document) trong RAM để chỉ đo đúng thời gian ghi vào MongoDB
const batches = [];
const baseTime = new Date("2026-01-01T00:00:00Z").getTime();
for (let b = 0; b < 10; b++) {
  const chunk = [];
  for (let k = 1; k <= 10000; k++) {
    const i = b * 10000 + k;
    chunk.push({
      _id: i,
      shopId: 1 + (i % 200),
      categoryId: 1 + ((i * 17) % 25),
      name: "San pham thu nghiem toc do ghi " + i,
      price: 50000 + ((i * 7919) % 2000) * 10000,
      stock: (i * 31) % 150,
      soldCount: (i * 101) % 5000,
      ratingAvg: Math.round((3.0 + (i % 21) / 10) * 10) / 10,
      status: i % 10 === 0 ? "HIDDEN" : "ACTIVE",
      createdAt: new Date(baseTime + (i % 300) * 86400000),
    });
  }
  batches.push(chunk);
}

function measureWrite(label, indexSpecs) {
  db.exp_idx_write.drop();
  db.createCollection("exp_idx_write");
  for (const [key, opts] of indexSpecs) {
    db.exp_idx_write.createIndex(key, opts);
  }

  const tIns0 = Date.now();
  for (const chunk of batches) {
    db.exp_idx_write.insertMany(chunk, { ordered: false });
  }
  const dIns = Date.now() - tIns0;

  const tUpd0 = Date.now();
  db.exp_idx_write.updateMany(
    { _id: { $lte: 20000 } },
    { $inc: { price: 1000, soldCount: 1 }, $set: { status: "HIDDEN" } }
  );
  const dUpd = Date.now() - tUpd0;

  db.adminCommand({ fsync: 1 });
  const st = db.runCommand({ collStats: "exp_idx_write" });
  print(
    `${label.padEnd(38)} INSERT 100k=${String(dIns).padStart(6)} ms | ` +
    `UPDATE 20k=${String(dUpd).padStart(6)} ms | ` +
    `Disk=${KB(st.storageSize).padStart(7)} KB | ` +
    `Index=${KB(st.totalIndexSize).padStart(8)} KB`
  );
}

print("==== 3.1 So sánh INSERT 100.000 docs & UPDATE 20.000 docs với 0, 3 và 6 index phụ ====");

// Làm nóng WiredTiger allocator trước khi đo
db.exp_idx_write.drop();
db.exp_idx_write.insertMany(batches[0], { ordered: false });
db.exp_idx_write.drop();

measureWrite("0 index phụ (chỉ có _id)", []);

measureWrite("3 index phụ (shop + ESR + name)", [
  [{ shopId: 1 }, { name: "ix_w_1" }],
  [{ categoryId: 1, status: 1, soldCount: -1, price: 1 }, { name: "ix_w_2" }],
  [{ name: 1 }, { name: "ix_w_3" }],
]);

measureWrite("6 index phụ (+ 1 _id = 7 index)", [
  [{ shopId: 1 }, { name: "ix_w_1" }],
  [{ categoryId: 1, status: 1, soldCount: -1, price: 1 }, { name: "ix_w_2" }],
  [{ name: 1 }, { name: "ix_w_3" }],
  [{ status: 1, price: 1 }, { name: "ix_w_4" }],
  [{ status: 1, createdAt: -1 }, { name: "ix_w_5" }],
  [{ ratingAvg: -1, soldCount: -1 }, { name: "ix_w_6" }],
]);
