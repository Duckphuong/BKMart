// =====================================================================
// Topic 02 · Indexing · MongoDB — Thí nghiệm 1: Single-field, Compound Index
// theo quy tắc ESR (Equality -> Sort -> Range), Covered Query & hint()
// Cùng 100.000 sản phẩm và công thức sinh dữ liệu với oracle/01_btree_and_esr.sql.
// Chạy:
//   docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/02-indexing/mongo/01_btree_and_esr.js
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

db.exp_idx_products.drop();
db.createCollection("exp_idx_products");

print(`==== 1.1 Nạp ${N.toLocaleString("vi-VN")} sản phẩm vào exp_idx_products (chỉ có _id) ====`);
const prefixes = [
  "Laptop Gaming Asus ROG ",
  "Ao Thun Cotton Coolmate ",
  "Dien Thoai Samsung Galaxy ",
  "Tai Nghe Bluetooth Sony ",
  "Ban Phim Co Akko ",
  "Chuot Khong Day Logitech ",
  "Giay Chay Bo Nike Air ",
  "Balo Chong Nuoc Mikkor ",
];
const baseTime = new Date("2026-01-01T00:00:00Z").getTime();
let batch = [];
for (let i = 1; i <= N; i++) {
  const status = i % 20 === 0 ? "BANNED" : i % 10 === 1 ? "HIDDEN" : "ACTIVE";
  batch.push({
    _id: i,
    shopId: 1 + (i % 200),
    categoryId: 1 + ((i * 17) % 25),
    name: prefixes[i % 8] + i,
    price: 50000 + ((i * 7919) % 2000) * 10000,
    stock: (i * 31) % 150,
    soldCount: (i * 101) % 5000,
    ratingAvg: Math.round((3.0 + (i % 21) / 10) * 10) / 10,
    status,
    createdAt: new Date(baseTime + (i % 300) * 86400000),
  });
  if (batch.length === 10000) {
    db.exp_idx_products.insertMany(batch, { ordered: false });
    batch = [];
  }
}

print("\n==== 1.2 Q1: Tìm sản phẩm theo prefix tên (Single-field B-Tree Index) ====");
const q1Filter = { name: /^Laptop Gaming Asus ROG 88/ };
bench("Q1 [Chưa có index] prefix regex /^Laptop...88/", () =>
  db.exp_idx_products.find(q1Filter, { name: 1, price: 1 }).toArray().length
);
summarizeExplain("Q1 chưa có index", db.exp_idx_products.find(q1Filter).explain("executionStats"));

db.exp_idx_products.createIndex({ name: 1 }, { name: "ix_exp_name" });
bench("Q1 [Có index {name: 1}] prefix regex", () =>
  db.exp_idx_products.find(q1Filter, { name: 1, price: 1 }).toArray().length
);
summarizeExplain("Q1 có ix_exp_name", db.exp_idx_products.find(q1Filter).explain("executionStats"));
summarizeExplain("Q1 regex không neo /Asus ROG 88/", db.exp_idx_products.find({ name: /Asus ROG 88/ }).explain("executionStats"));

print("\n==== 1.3 Q2: Lọc Danh mục + Trạng thái + Khoảng giá + Sắp xếp Bán chạy (Quy tắc ESR) ====");
const q2Filter = { categoryId: 5, status: "ACTIVE", price: { $gte: 500000, $lte: 3000000 } };
const q2Sort = { soldCount: -1 };

bench("Q2 [0. Chưa có index] COLLSCAN + SORT", () =>
  db.exp_idx_products.find(q2Filter).sort(q2Sort).limit(20).toArray().length
);
summarizeExplain("Q2 [0. Chưa có index]", db.exp_idx_products.find(q2Filter).sort(q2Sort).limit(20).explain("executionStats"));

// Thiết kế sai thứ tự (Equality -> Range -> Sort)
db.exp_idx_products.createIndex({ categoryId: 1, status: 1, price: 1, soldCount: -1 }, { name: "ix_exp_wrong_ers" });
bench("Q2 [1. Sai thứ tự E-R-S] vẫn phải SORT in-memory", () =>
  db.exp_idx_products.find(q2Filter).sort(q2Sort).limit(20).hint("ix_exp_wrong_ers").toArray().length
);
summarizeExplain("Q2 [1. Sai thứ tự E-R-S]", db.exp_idx_products.find(q2Filter).sort(q2Sort).limit(20).hint("ix_exp_wrong_ers").explain("executionStats"));

// Thiết kế đúng quy tắc ESR (Equality -> Sort -> Range)
db.exp_idx_products.createIndex({ categoryId: 1, status: 1, soldCount: -1, price: 1 }, { name: "ix_exp_esr" });
bench("Q2 [2. Đúng ESR (cat,status,sold:-1,price)]", () =>
  db.exp_idx_products.find(q2Filter).sort(q2Sort).limit(20).hint("ix_exp_esr").toArray().length
);
summarizeExplain("Q2 [2. Đúng thứ tự ESR]", db.exp_idx_products.find(q2Filter).sort(q2Sort).limit(20).hint("ix_exp_esr").explain("executionStats"));

// Minh họa Query Planner tự chọn ix_exp_esr so với ép hint(ix_exp_wrong_ers)
db.exp_idx_products.dropIndex("ix_exp_wrong_ers");

print("\n==== 1.4 Q3: Covered Query (chỉ đọc từ Index, totalDocsExamined = 0) ====");
bench("Q3 [Có đọc document] lấy thêm name, stock", () =>
  db.exp_idx_products.find(q2Filter, { categoryId: 1, soldCount: 1, price: 1, name: 1, stock: 1 }). hint("ix_exp_esr").toArray().length
);
summarizeExplain("Q3 [Có đọc document]", db.exp_idx_products.find(q2Filter, { categoryId: 1, soldCount: 1, price: 1, name: 1, stock: 1 }).hint("ix_exp_esr").explain("executionStats"));

bench("Q3 [Covered Query] projection {_id:0, cat, sold, price}", () =>
  db.exp_idx_products.find(q2Filter, { _id: 0, categoryId: 1, soldCount: 1, price: 1 }).hint("ix_exp_esr").toArray().length
);
summarizeExplain("Q3 [Covered Query: docs=0]", db.exp_idx_products.find(q2Filter, { _id: 0, categoryId: 1, soldCount: 1, price: 1 }).hint("ix_exp_esr").explain("executionStats"));

print("\n==== 1.5 Dung lượng các index trong TN1 ====");
db.adminCommand({ fsync: 1 });
const st = db.runCommand({ collStats: "exp_idx_products" });
print(`exp_idx_products: data=${KB(st.size)} KB | storage=${KB(st.storageSize)} KB | totalIndexSize=${KB(st.totalIndexSize)} KB`);
for (const [k, v] of Object.entries(st.indexSizes)) {
  print(`  - ${k.padEnd(24)} ${KB(v).padStart(8)} KB`);
}
