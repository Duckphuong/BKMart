// =====================================================================
// Topic 02 · Indexing · MongoDB — Thí nghiệm 2: Partial Index, TTL Index,
// Multikey Index (mảng tags), Text Index & Wildcard Index (attributes.$**)
// Cùng 100.000 document và công thức sinh dữ liệu với oracle/02_specialized_indexes.sql.
// Chạy:
//   docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/02-indexing/mongo/02_specialized_indexes.js
// =====================================================================
const N = 100000;
const KB = (b) => (b / 1024).toFixed(1);

function bench(label, fn, runs = 5) {
  let n = fn();
  let total = 0;
  for (let i = 0; i < runs; i++) {
    const t = Date.now();
    n = fn();
    total += Date.now() - t;
  }
  print(`${label.padEnd(54)} rows=${String(n).padStart(7)}   avg=${(total / runs).toFixed(2).padStart(9)} ms`);
}

function summarizeExplain(title, exp) {
  const stats = exp.executionStats;
  const stages = [];
  function walk(node) {
    if (!node) return;
    if (node.stage) stages.push(node.stage);
    if (node.inputStage) walk(node.inputStage);
    if (node.inputStages) node.inputStages.forEach(walk);
  }
  walk(stats.executionStages);
  print(
    `  [Plan] ${title.padEnd(36)} stages=${stages.join(" <- ").padEnd(34)} ` +
    `time=${String(stats.executionTimeMillis).padStart(3)}ms  keys=${String(stats.totalKeysExamined).padStart(6)}  docs=${String(stats.totalDocsExamined).padStart(6)}`
  );
}

db.exp_idx_special.drop();
db.createCollection("exp_idx_special");

print(`==== 2.1 Nạp ${N.toLocaleString("vi-VN")} document vào exp_idx_special ====`);
const payMethods = ["COD", "BANK", "EWALLET"];
const regions = ["HCM", "HN", "DN", "CT"];
const brands = ["Asus", "Samsung", "Sony", "Coolmate", "Logitech"];
const rams = ["8GB", "16GB", "32GB", "64GB"];
let batch = [];
for (let i = 1; i <= N; i++) {
  const status = i % 20 === 0 ? "PENDING" : i % 10 === 1 ? "CANCELLED" : "DELIVERED";
  const isWaterproof = i % 25 === 0;
  batch.push({
    _id: i,
    itemId: i,
    status,
    paymentMethod: payMethods[i % 3],
    region: regions[i % 4],
    description:
      "San pham chinh hang bao hanh 24 thang " +
      (isWaterproof ? "chong nuoc ip68 cao cap " : "tieu chuan ") +
      "ma so " + i,
    tags: isWaterproof ? ["chinh-hang", "waterproof", "ip68"] : ["chinh-hang", "standard"],
    attributes: {
      brand: brands[i % 5],
      ram: rams[i % 4],
      warrantyMonths: 24,
    },
    updatedAt: new Date(Date.now() - (i % 60) * 86400000),
  });
  if (batch.length === 10000) {
    db.exp_idx_special.insertMany(batch, { ordered: false });
    batch = [];
  }
}

print("\n==== 2.2 Q4: Partial Index (chỉ đánh index cho 5% đơn PENDING) vs Full Index ====");
db.exp_idx_special.createIndex({ status: 1, itemId: 1 }, { name: "ix_exp_full_status" });
db.exp_idx_special.createIndex(
  { itemId: 1 },
  { name: "ix_exp_partial_pending", partialFilterExpression: { status: "PENDING" } }
);
db.adminCommand({ fsync: 1 });
let st = db.runCommand({ collStats: "exp_idx_special" });
print(`  Dung lượng ix_exp_full_status (100% docs):     ${KB(st.indexSizes.ix_exp_full_status).padStart(8)} KB`);
print(`  Dung lượng ix_exp_partial_pending (5% docs):   ${KB(st.indexSizes.ix_exp_partial_pending).padStart(8)} KB`);
bench("Q4 [Partial Index status='PENDING' (5.000 docs)]", () =>
  db.exp_idx_special.find({ status: "PENDING", itemId: { $gt: 0 } }, { _id: 0, itemId: 1 }).hint("ix_exp_partial_pending").toArray().length
);
summarizeExplain("Q4 Partial Index", db.exp_idx_special.find({ status: "PENDING", itemId: { $gt: 0 } }, { _id: 0, itemId: 1 }).hint("ix_exp_partial_pending").explain("executionStats"));
db.exp_idx_special.dropIndex("ix_exp_full_status");
db.exp_idx_special.dropIndex("ix_exp_partial_pending");

print("\n==== 2.3 Q5: Wildcard Index trên thuộc tính động (attributes.$**) ====");
const q5Filter = { "attributes.brand": "Asus", "attributes.ram": "16GB" };
bench("Q5 [Chưa có Wildcard Index] lọc attributes.brand+ram", () =>
  db.exp_idx_special.countDocuments(q5Filter)
);
summarizeExplain("Q5 chưa có index", db.exp_idx_special.find(q5Filter).explain("executionStats"));

// Wildcard index tự động đánh chỉ mục mọi trường con bên trong attributes mà không cần biết trước tên trường
db.exp_idx_special.createIndex({ "attributes.$**": 1 }, { name: "ix_exp_wildcard_attrs" });
bench("Q5 [Có Wildcard Index attributes.$**]", () =>
  db.exp_idx_special.countDocuments(q5Filter)
);
summarizeExplain("Q5 có Wildcard Index", db.exp_idx_special.find(q5Filter).explain("executionStats"));

print("\n==== 2.4 Q6a: Multikey Index trên mảng tags ====");
bench("Q6a [Chưa có Multikey Index] tags='waterproof'", () =>
  db.exp_idx_special.countDocuments({ tags: "waterproof" })
);
db.exp_idx_special.createIndex({ tags: 1 }, { name: "ix_exp_multikey_tags" });
bench("Q6a [Có Multikey Index {tags: 1}] tags='waterproof'", () =>
  db.exp_idx_special.countDocuments({ tags: "waterproof" })
);
summarizeExplain("Q6a Multikey Index", db.exp_idx_special.find({ tags: "waterproof" }).explain("executionStats"));

print("\n==== 2.5 Q6b: Text Index tìm kiếm toàn văn trên description vs Regex %...% ====");
bench("Q6b [Regex /chong nuoc/] COLLSCAN toàn bộ 100k docs", () =>
  db.exp_idx_special.countDocuments({ description: /chong nuoc/ })
);
db.exp_idx_special.createIndex(
  { description: "text", tags: "text" },
  { name: "ix_exp_text_desc", default_language: "none" }
);
bench("Q6b [Text Index $text: '\"chong nuoc\"' (phrase)]", () =>
  db.exp_idx_special.countDocuments({ $text: { $search: "\"chong nuoc\"" } })
);
summarizeExplain("Q6b Text Index", db.exp_idx_special.find({ $text: { $search: "\"chong nuoc\"" } }).explain("executionStats"));

print("\n==== 2.6 TTL Index: tự động xóa giỏ hàng / log quá hạn (30 ngày) ====");
db.exp_idx_special.createIndex(
  { updatedAt: 1 },
  { name: "ix_exp_ttl_updated", expireAfterSeconds: 30 * 86400 }
);

db.adminCommand({ fsync: 1 });
st = db.runCommand({ collStats: "exp_idx_special" });
print(`exp_idx_special: data=${KB(st.size)} KB | storage=${KB(st.storageSize)} KB | totalIndexSize=${KB(st.totalIndexSize)} KB`);
for (const [k, v] of Object.entries(st.indexSizes)) {
  print(`  - ${k.padEnd(28)} ${KB(v).padStart(8)} KB`);
}
