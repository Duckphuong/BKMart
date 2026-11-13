// =====================================================================
// Topic 02 · Indexing · MongoDB — Thí nghiệm 0: Toàn cảnh các index thực tế của BKMart
// Chạy:
//   docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/02-indexing/mongo/00_overview.js
// =====================================================================
const KB = (b) => (b / 1024).toFixed(1);
const collections = ["product_details", "reviews", "carts", "activity_logs"];

print("==== 0.1 Danh sách index và dung lượng trên từng collection của BKMart ====");
for (const name of collections) {
  const stats = db.runCommand({ collStats: name });
  print(`\n[${name}] docs=${stats.count} | data(BSON)=${KB(stats.size)} KB | disk=${KB(stats.storageSize)} KB | totalIndexSize=${KB(stats.totalIndexSize)} KB`);
  const indexes = db[name].getIndexes();
  for (const idx of indexes) {
    const sizeKb = KB(stats.indexSizes[idx.name] || 0);
    const props = [];
    if (idx.unique) props.push("UNIQUE");
    if (idx.weights) props.push(`TEXT(weights=${JSON.stringify(idx.weights)}, lang=${idx.default_language})`);
    if (idx.expireAfterSeconds !== undefined) props.push(`TTL(${idx.expireAfterSeconds}s)`);
    print(`  - ${idx.name.padEnd(28)} key=${JSON.stringify(idx.key).padEnd(42)} size=${sizeKb.padStart(6)} KB  ${props.join(" ")}`);
  }
}
