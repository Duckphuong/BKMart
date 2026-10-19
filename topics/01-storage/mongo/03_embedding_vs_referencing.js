// =====================================================================
// Topic 01 · Storage · MongoDB — Thí nghiệm 3: nhúng (embedding) hay tham chiếu (referencing)?
// Câu hỏi thiết kế của BKMart: review có nên nhúng vào document sản phẩm không?
//   Thiết kế E (embed): exp_product_embed { _id, name, reviews: [ ... ] }
//   Thiết kế R (ref)  : exp_product_ref { _id, name }  +  exp_reviews { productId, ... }
// Đo: kích thước document, giới hạn 16MB, chi phí thêm 1 review, chi phí đọc trang sản phẩm.
// Phía Oracle không có câu hỏi này: review luôn là 1 bảng riêng + FK (chuẩn hóa).
// Chạy: docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/01-storage/mongo/03_embedding_vs_referencing.js
// =====================================================================
const LIMIT = 16 * 1024 * 1024;
const review = (k) => ({
  userId: 1 + (k % 500), userName: `Khách hàng ${k % 500}`, rating: 1 + (k % 5),
  comment: "Hàng đẹp, đúng mô tả, giao nhanh. Đóng gói cẩn thận, shop tư vấn nhiệt tình. Sẽ ủng hộ shop tiếp!",
  images: [], createdAt: new Date(Date.now() - k * 60000),
});

print("==== 3.1 Kích thước 1 review ====");
const one = bsonsize(review(1));
print(`1 review ≈ ${one} byte  =>  về lý thuyết 1 document chứa tối đa ~${Math.floor(LIMIT / one).toLocaleString()} review`);

print("\n==== 3.2 Thiết kế E: nhúng review cho tới khi chạm giới hạn 16MB ====");
db.exp_product_embed.drop();
db.exp_product_embed.insertOne({ _id: 1, name: "Tai nghe bán chạy nhất sàn", reviews: [] });
let count = 0;
const milestones = [100, 1000, 10000, 50000, 100000];
const pushTimes = [];
try {
  while (true) {
    const t = Date.now();
    db.exp_product_embed.updateOne({ _id: 1 }, { $push: { reviews: { $each: Array.from({ length: 1000 }, (_, k) => review(count + k)) } } });
    pushTimes.push({ size: count, ms: Date.now() - t });
    count += 1000;
    if (milestones.includes(count)) {
      const size = bsonsize(db.exp_product_embed.findOne({ _id: 1 }));
      print(`${String(count).padStart(7)} review -> document ${(size / 1024 / 1024).toFixed(2)} MB`);
    }
  }
} catch (e) {
  print(`LỖI khi thêm review thứ ${count + 1}..${count + 1000}: ${e.codeName || e.code} — ${String(e.message).slice(0, 110)}`);
}
const full = bsonsize(db.exp_product_embed.findOne({ _id: 1 }));
print(`=> Dừng ở ${count.toLocaleString()} review, document = ${(full / 1024 / 1024).toFixed(2)} MB (giới hạn 16 MB)`);
const avgFirst = pushTimes.slice(0, 5).reduce((s, x) => s + x.ms, 0) / 5;
const avgLast = pushTimes.slice(-5).reduce((s, x) => s + x.ms, 0) / 5;
print(`Thời gian $push 1000 review: lúc document nhỏ ~${avgFirst.toFixed(0)} ms, lúc document gần 16MB ~${avgLast.toFixed(0)} ms (WiredTiger ghi lại CẢ document)`);

print("\n==== 3.3 Thiết kế R: review ở collection riêng, tham chiếu bằng productId ====");
db.exp_product_ref.drop(); db.exp_reviews.drop();
db.exp_product_ref.insertOne({ _id: 1, name: "Tai nghe bán chạy nhất sàn", ratingAvg: 3, ratingCount: count });
let t = Date.now();
for (let k = 0; k < count; k += 10000) db.exp_reviews.insertMany(Array.from({ length: Math.min(10000, count - k) }, (_, x) => ({ productId: 1, ...review(k + x) })), { ordered: false });
print(`Nạp ${count.toLocaleString()} review vào exp_reviews: ${Date.now() - t} ms`);
db.exp_reviews.createIndex({ productId: 1, createdAt: -1 }); // trang sản phẩm luôn cần "review mới nhất của sản phẩm X"

print("\n==== 3.4 Thêm 1 review mới (thao tác ghi phổ biến nhất) ====");
function timeIt(label, fn, runs = 20) {
  fn(); let total = 0;
  for (let i = 0; i < runs; i++) { const s = Date.now(); fn(); total += Date.now() - s; }
  print(`${label.padEnd(52)} avg=${(total / runs).toFixed(2).padStart(8)} ms`);
}
db.exp_product_embed.updateOne({ _id: 1 }, { $pop: { reviews: 1 } }); // chừa chỗ cho phép đo
timeIt("E: $push 1 review vào document ~16MB (rồi $pop lại)", () => {
  db.exp_product_embed.updateOne({ _id: 1 }, { $push: { reviews: review(1) } });
  db.exp_product_embed.updateOne({ _id: 1 }, { $pop: { reviews: 1 } });
}, 5);
timeIt("R: insertOne 1 review vào exp_reviews", () => db.exp_reviews.insertOne({ productId: 1, ...review(1) }));

print("\n==== 3.5 Đọc trang sản phẩm: thông tin + 10 review mới nhất ====");
timeIt("E: findOne + $slice 10 review cuối", () => db.exp_product_embed.findOne({ _id: 1 }, { name: 1, reviews: { $slice: -10 } }));
timeIt("E: findOne cả document (không projection)", () => db.exp_product_embed.findOne({ _id: 1 }), 5);
timeIt("R: findOne sản phẩm + find 10 review (index)", () => { db.exp_product_ref.findOne({ _id: 1 }); db.exp_reviews.find({ productId: 1 }).sort({ createdAt: -1 }).limit(10).toArray(); });

print("\n==== 3.6 Khi nào nhúng là hợp lý? Giỏ hàng: số món ít, luôn đọc/ghi cùng nhau ====");
const cart = db.carts.findOne({ "items.3": { $exists: true } });
print(`carts userId=${cart.userId}: ${cart.items.length} món, ${bsonsize(cart)} byte -> nhúng items là đúng (1 lần đọc, cập nhật nguyên tử)`);
