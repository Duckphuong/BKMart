// =====================================================================
// Topic 05 · Query Processing · MongoDB — Thí nghiệm 2:
// So sánh "Đơn hàng kèm sản phẩm kèm shop" theo 3 cách:
//   Cách 1 (Oracle JOIN): xem ở oracle/02_join_algorithms.sql
//   Cách 2 (MongoDB $lookup trên 3 collection tách rời: chưa có index vs có index)
//   Cách 3 (MongoDB Embedded Document: nhúng sẵn shop và mảng items[] vào đơn hàng)
// Cùng 500 shop, 50.000 đơn hàng và 100.000 dòng chi tiết đơn với oracle/02_join_algorithms.sql.
// Chạy:
//   docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/05-query-processing/mongo/02_lookup_vs_embedding.js
// =====================================================================
const KB = (b) => (b / 1024).toFixed(1);

function bench(label, fn, runs = 5) {
  let n = fn();
  let total = 0;
  for (let i = 0; i < runs; i++) {
    const t = Date.now();
    n = fn();
    total += Date.now() - t;
  }
  print(`${label.padEnd(56)} rows=${String(n).padStart(7)}   avg=${(total / runs).toFixed(2).padStart(9)} ms`);
}

for (const c of ["exp_qp_shops", "exp_qp_orders", "exp_qp_items", "exp_qp_orders_embedded"]) {
  db[c].drop();
  db.createCollection(c);
}

print("==== 2.1 Nạp dữ liệu: 500 shop, 50.000 đơn hàng, 100.000 chi tiết đơn (Chuẩn hóa vs Nhúng) ====");
const cities = ["HCM", "HN", "DN"];
const shops = [];
for (let s = 1; s <= 500; s++) {
  shops.push({ _id: s, name: "Shop Chinh Hang " + s, city: cities[s % 3] });
}
db.exp_qp_shops.insertMany(shops, { ordered: false });

const baseTime = new Date("2026-01-01T00:00:00Z").getTime();
let orderBatch = [];
let itemBatch = [];
let embedBatch = [];

for (let o = 1; o <= 50000; o++) {
  const buyerId = 1 + (o % 2500);
  const shopId = 1 + (o % 500);
  const status = o % 5 === 0 ? "CANCELLED" : "DELIVERED";
  const total = 250000 + ((o * 101) % 2000) * 1000;
  const createdAt = new Date(baseTime + (o % 300) * 86400000);

  orderBatch.push({ _id: o, buyerId, shopId, status, total, createdAt });

  const items = [];
  for (let k = 1; k <= 2; k++) {
    const prodId = 1 + ((o * k * 13) % 10000);
    const unitPrice = 100000 + ((o * k * 37) % 1000) * 1000;
    const itemDoc = {
      orderId: o,
      itemNo: k,
      productId: prodId,
      productName: "San pham " + prodId,
      quantity: k,
      unitPrice,
    };
    itemBatch.push(itemDoc);
    items.push({ itemNo: k, productId: prodId, productName: itemDoc.productName, quantity: k, unitPrice });
  }

  embedBatch.push({
    _id: o,
    buyerId,
    status,
    total,
    createdAt,
    shop: { id: shopId, name: "Shop Chinh Hang " + shopId, city: cities[shopId % 3] },
    items,
  });

  if (orderBatch.length === 10000) {
    db.exp_qp_orders.insertMany(orderBatch, { ordered: false });
    db.exp_qp_items.insertMany(itemBatch, { ordered: false });
    db.exp_qp_orders_embedded.insertMany(embedBatch, { ordered: false });
    orderBatch = [];
    itemBatch = [];
    embedBatch = [];
  }
}

db.exp_qp_orders.createIndex({ buyerId: 1 });
db.exp_qp_orders.createIndex({ shopId: 1 });
db.exp_qp_orders_embedded.createIndex({ buyerId: 1 });

print("\n==== 2.2 Kịch bản A (OLTP): Lấy đơn hàng + sản phẩm + shop của 1 khách hàng (buyerId = 42 -> 20 đơn) ====");
// 1. $lookup khi CHƯA có index trên exp_qp_items.orderId -> mỗi đơn phải COLLSCAN 100.000 dòng exp_qp_items!
bench("Kịch bản A [1. Mongo $lookup CHƯA có index orderId]", () =>
  db.exp_qp_orders
    .aggregate([
      { $match: { buyerId: 42 } },
      { $lookup: { from: "exp_qp_shops", localField: "shopId", foreignField: "_id", as: "shop" } },
      { $lookup: { from: "exp_qp_items", localField: "_id", foreignField: "orderId", as: "items" } },
    ])
    .toArray().length
);

// 2. Tạo index trên exp_qp_items.orderId -> $lookup chuyển sang Indexed Nested Loop
db.exp_qp_items.createIndex({ orderId: 1 }, { name: "ix_items_orderId" });
bench("Kịch bản A [2. Mongo $lookup CÓ index orderId]", () =>
  db.exp_qp_orders
    .aggregate([
      { $match: { buyerId: 42 } },
      { $lookup: { from: "exp_qp_shops", localField: "shopId", foreignField: "_id", as: "shop" } },
      { $lookup: { from: "exp_qp_items", localField: "_id", foreignField: "orderId", as: "items" } },
    ])
    .toArray().length
);

// 3. Thiết kế nhúng (Embedded): chỉ đọc đúng 20 document từ 1 collection duy nhất, không cần join!
bench("Kịch bản A [3. Mongo Embedded (nhúng sẵn items+shop)]", () =>
  db.exp_qp_orders_embedded.find({ buyerId: 42 }).toArray().length
);

print("\n==== 2.3 Kịch bản B (OLAP): Tính tổng doanh thu theo thành phố trên toàn bộ 50.000 đơn + 100.000 items ====");
// Lưu ý: MongoDB không có Hash Join cho $lookup thông thường, phải thực hiện 50.000 lần tra index!
bench("Kịch bản B [Mongo $lookup trên 50.000 đơn + $unwind]", () =>
  db.exp_qp_orders
    .aggregate([
      { $match: { status: "DELIVERED" } },
      { $lookup: { from: "exp_qp_shops", localField: "shopId", foreignField: "_id", as: "shop" } },
      { $unwind: "$shop" },
      { $lookup: { from: "exp_qp_items", localField: "_id", foreignField: "orderId", as: "items" } },
      { $unwind: "$items" },
      { $group: { _id: "$shop.city", revenue: { $sum: { $multiply: ["$items.quantity", "$items.unitPrice"] } } } },
    ])
    .toArray().length
);

bench("Kịch bản B [Mongo Embedded + $unwind + $group]", () =>
  db.exp_qp_orders_embedded
    .aggregate([
      { $match: { status: "DELIVERED" } },
      { $unwind: "$items" },
      { $group: { _id: "$shop.city", revenue: { $sum: { $multiply: ["$items.quantity", "$items.unitPrice"] } } } },
    ])
    .toArray().length
);

print("\n==== 2.4 So sánh dung lượng Chuẩn hóa (3 collection) vs Nhúng (1 collection) ====");
db.adminCommand({ fsync: 1 });
for (const c of ["exp_qp_shops", "exp_qp_orders", "exp_qp_items", "exp_qp_orders_embedded"]) {
  const s = db.runCommand({ collStats: c });
  print(`  ${c.padEnd(26)} docs=${String(s.count).padStart(6)} | BSON=${KB(s.size).padStart(8)} KB | Disk=${KB(s.storageSize).padStart(7)} KB | Index=${KB(s.totalIndexSize).padStart(7)} KB`);
}
