// =====================================================================
// Topic 01 · Storage · MongoDB — Thí nghiệm 1: thuộc tính "mỗi ngành hàng một kiểu"
// Cùng 100.000 sản phẩm, CÙNG công thức sinh dữ liệu với oracle/01_flexible_attributes.sql.
// Không tạo index phụ (chỉ _id) để so sánh công bằng — index là topic 02.
// Chạy: docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/01-storage/mongo/01_flexible_attributes.js
// =====================================================================
const N = 100000;
const MB = (b) => (b / 1024 / 1024).toFixed(2);
function bench(label, fn, runs = 5) {
  let n = fn();
  let total = 0; // lần đầu: làm nóng cache
  for (let i = 0; i < runs; i++) {
    const t = Date.now();
    n = fn();
    total += Date.now() - t;
  }
  print(
    `${label.padEnd(48)} rows=${String(n).padStart(7)}   avg=${(total / runs).toFixed(2).padStart(9)} ms`,
  );
}
const pick = (arr, k) => arr[k % arr.length];

db.exp_products.drop();
db.createCollection("exp_products"); // mặc định: block_compressor=snappy

print("==== 1.2 Nạp dữ liệu ====");
let t0 = Date.now();
let batch = [];
for (let i = 1; i <= N; i++) {
  const j = Math.floor(i / 4);
  const category = ["laptop", "shirt", "phone", "book"][i % 4];
  let attributes;
  if (category === "laptop")
    attributes = {
      cpu: pick(
        [
          "Intel Core i5",
          "Intel Core i7",
          "AMD Ryzen 5",
          "AMD Ryzen 7",
          "Apple M4",
        ],
        j,
      ),
      ram: pick(["8GB", "16GB", "32GB"], j),
      ssd: pick(["256GB", "512GB", "1TB", "512GB", "256GB", "1TB", "512GB"], j),
      weightKg: Math.round((1.1 + (j % 15) / 10) * 10) / 10,
    };
  else if (category === "shirt")
    attributes = {
      size: pick(["S", "M", "L", "XL"], j),
      color: pick(["Đen", "Trắng", "Xám", "Be", "Xanh navy"], j),
      material: pick(["Cotton", "Polyester", "Cotton co giãn"], j),
    };
  else if (category === "phone")
    attributes = {
      ram: pick(["6GB", "8GB", "12GB"], j),
      storage: pick(["128GB", "256GB", "512GB", "128GB", "256GB"], j),
      screen: pick(["6.1 inch", "6.7 inch"], j),
      batteryMah: 4000 + (j % 20) * 100,
    };
  else
    attributes = {
      author: `Tác giả ${j % 500}`,
      pages: 100 + (j % 600),
      cover: pick(["Bìa mềm", "Bìa cứng"], j),
      year: 2010 + (j % 17),
    };
  batch.push({
    _id: i,
    category,
    name:
      {
        laptop: "Laptop ",
        shirt: "Áo thun ",
        phone: "Điện thoại ",
        book: "Sách ",
      }[category] + i,
    price: 100000 + ((i * 7919) % 30000) * 1000,
    attributes,
  });
  if (batch.length === 10000) {
    db.exp_products.insertMany(batch, { ordered: false });
    batch = [];
  }
}
print(
  `${"Document: nạp 100.000 sản phẩm + thuộc tính".padEnd(48)}${String(Date.now() - t0).padStart(9)} ms`,
);

print("\n==== 1.3 Dung lượng ====");
db.adminCommand({ fsync: 1 }); // ép checkpoint để storageSize phản ánh đúng dữ liệu đã ghi
const s = db.runCommand({ collStats: "exp_products" });
print(
  `exp_products: docs=${s.count}  avgDoc=${s.avgObjSize} B  data(BSON)=${MB(s.size)} MB  disk(snappy)=${MB(s.storageSize)} MB  index(_id)=${MB(s.totalIndexSize)} MB`,
);

print("\n==== 1.4 Q1: laptop RAM 16GB và CPU AMD ====");
bench("Document (filter trên attributes.*)", () =>
  db.exp_products.countDocuments({
    category: "laptop",
    "attributes.ram": "16GB",
    "attributes.cpu": /^AMD/,
  }),
);

print("\n==== 1.5 Q2: sách có số trang 300..400 (so sánh kiểu SỐ) ====");
bench("Document (attributes.pages là số)", () =>
  db.exp_products.countDocuments({
    category: "book",
    "attributes.pages": { $gte: 300, $lte: 400 },
  }),
);

print("\n==== 1.6 Q3: lấy đầy đủ thuộc tính 1 sản phẩm (trang chi tiết) ====");
printjson(db.exp_products.findOne({ _id: 1000 }));

print(
  "\n==== 1.7 Q4: thêm thuộc tính mới warrantyMonths cho mọi laptop (không cần đổi schema) ====",
);
t0 = Date.now();
const r = db.exp_products.updateMany(
  { category: "laptop" },
  { $set: { "attributes.warrantyMonths": 24 } },
);
print(
  `${("updateMany $set: " + r.modifiedCount + " document").padEnd(48)}${String(Date.now() - t0).padStart(9)} ms`,
);

print("\n==== 1.8 Ràng buộc dữ liệu: ghi giá trị sai kiểu ====");
db.exp_products.updateOne(
  { _id: 3 },
  { $set: { "attributes.pages": "ba trăm" } },
);
print(
  "Không có validator -> MongoDB chấp nhận: pages = " +
    JSON.stringify(db.exp_products.findOne({ _id: 3 }).attributes.pages),
);
db.runCommand({
  collMod: "exp_products",
  validator: {
    $jsonSchema: {
      properties: {
        attributes: {
          properties: { pages: { bsonType: ["int", "long", "double"] } },
        },
      },
    },
  },
  validationLevel: "strict",
});
try {
  db.exp_products.updateOne(
    { _id: 7 },
    { $set: { "attributes.pages": "bốn trăm" } },
  );
  print("(không nên tới đây)");
} catch (e) {
  print(
    `Có $jsonSchema validator -> bị chặn: lỗi ${e.code} DocumentValidationFailure — ${String(e.message).slice(0, 60)}`,
  );
}
