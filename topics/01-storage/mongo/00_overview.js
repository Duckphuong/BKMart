// =====================================================================
// Topic 01 · Storage · MongoDB — Thí nghiệm 0: kiến trúc lưu trữ thực tế của BKMart
// Chạy: docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/01-storage/mongo/00_overview.js
// =====================================================================
const MB = (b) => (b / 1024 / 1024).toFixed(2);

print("==== 0.1 Storage engine và cấu hình ====");
const ss = db.serverStatus();
printjson({
  storageEngine: ss.storageEngine.name,
  persistent: ss.storageEngine.persistent,
  cacheMaxMB: Math.round(ss.wiredTiger.cache["maximum bytes configured"] / 1024 / 1024),
  cacheUsedMB: Math.round(ss.wiredTiger.cache["bytes currently in the cache"] / 1024 / 1024),
  journal: "WiredTiger journal (write-ahead log) trong /data/db/journal",
});

print("\n==== 0.2 Dữ liệu của ứng dụng: logic (BSON) vs dung lượng thật trên đĩa ====");
const APP = ["product_details", "reviews", "carts", "activity_logs"]; // bỏ các collection thí nghiệm exp_*
const sum = APP.map((n) => db.runCommand({ collStats: n })).reduce((a, s) => ({
  objects: a.objects + s.count, data: a.data + s.size, storage: a.storage + s.storageSize, index: a.index + s.totalIndexSize,
}), { objects: 0, data: 0, storage: 0, index: 0 });
printjson({ collections: APP.length, objects: sum.objects, dataSizeMB: MB(sum.data), storageSizeMB: MB(sum.storage), indexSizeMB: MB(sum.index) });

print("\n==== 0.3 Từng collection (dataSize = BSON chưa nén, storageSize = đã nén trên đĩa) ====");
for (const name of ["product_details", "reviews", "carts", "activity_logs"]) {
  const s = db.runCommand({ collStats: name });
  const compressor = (s.wiredTiger.creationString.match(/block_compressor=(\w*)/) || [])[1];
  print(`${name.padEnd(16)} docs=${String(s.count).padStart(6)}  avgDoc=${String(s.avgObjSize).padStart(5)} B  data=${MB(s.size).padStart(6)} MB  disk=${MB(s.storageSize).padStart(6)} MB  index=${MB(s.totalIndexSize).padStart(5)} MB  compressor=${compressor}`);
}

print("\n==== 0.4 Kích thước BSON của 1 document mẫu (giới hạn 16MB / document) ====");
const doc = db.product_details.findOne({ "variants.3": { $exists: true } });
print(`product_details productId=${doc.productId}: ${bsonsize(doc)} byte, ${doc.variants.length} biến thể, ${Object.keys(doc.attributes).length} thuộc tính`);
printjson({ attributes: doc.attributes, variants: doc.variants.slice(0, 2) });

print("\n==== 0.5 Mỗi collection / index là 1 file .wt riêng trên đĩa ====");
const files = db.adminCommand({ getCmdLineOpts: 1 }).parsed.storage?.dbPath || "/data/db";
print(`dbPath = ${files}  (xem bằng: docker exec bkmart-mongo ls -la /data/db)`);
for (const name of ["product_details", "reviews"]) {
  const s = db.runCommand({ collStats: name });
  print(`${name}: ${s.wiredTiger.uri}`);
}
