// =====================================================================
// Topic 01 · Storage · MongoDB — Thí nghiệm 2: nén block của WiredTiger
// Cùng 200.000 document (productId, name, description, lotCode) giống oracle/02_compression.sql,
// nạp vào 4 collection với block_compressor = none / snappy (mặc định) / zlib / zstd.
// Thêm 1 lần nạp có sắp xếp theo description để so với kết quả của Oracle.
// Chạy: docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/01-storage/mongo/02_compression.js
// =====================================================================
const N = 200000;
const MB = (b) => (b / 1024 / 1024).toFixed(1);
const brands = ["ASUS", "Dell", "Coolmate", "Samsung", "Nhã Nam"];
const cats = ["Laptop ", "Áo thun ", "Điện thoại ", "Sách "];
const lines = ["Cấu hình mạnh, phù hợp sinh viên và dân văn phòng. ", "Chất liệu cotton thoáng mát, form rộng dễ mặc. ", "Màn hình sắc nét, pin trâu dùng cả ngày. ", "Sách in đẹp, giấy dày, không lóa mắt. "];
const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const lot = () => Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");

const docs = [];
for (let i = 1; i <= N; i++) {
  docs.push({
    _id: i,
    name: cats[i % 4] + brands[i % 5] + " " + i,
    description: `${brands[i % 5]} - sản phẩm chính hãng, bảo hành ${6 + (i % 3) * 6} tháng. ${lines[i % 4]}Giao hàng toàn quốc, đổi trả trong 7 ngày nếu lỗi do nhà sản xuất. Shop cam kết hàng giống mô tả.`,
    lotCode: lot(),
  });
}
const sorted = [...docs].sort((a, b) => (a.description < b.description ? -1 : a.description > b.description ? 1 : 0));

const variants = [["none", docs], ["snappy", docs], ["zlib", docs], ["zstd", docs], ["zstd", sorted, "_sorted"]];
const rows = [];
for (const [compressor, data, suffix = ""] of variants) {
  const name = `exp_desc_${compressor}${suffix}`;
  db.getCollection(name).drop();
  db.createCollection(name, { storageEngine: { wiredTiger: { configString: `block_compressor=${compressor}` } } });
  const t = Date.now();
  for (let k = 0; k < data.length; k += 10000) db.getCollection(name).insertMany(data.slice(k, k + 10000), { ordered: false });
  const loadMs = Date.now() - t;
  db.adminCommand({ fsync: 1 });
  rows.push({ name, loadMs });
}

print("==== 2.3 Dung lượng (dataSize = BSON chưa nén) ====");
const base = db.runCommand({ collStats: "exp_desc_none" }).storageSize;
for (const { name, loadMs } of rows) {
  const s = db.runCommand({ collStats: name });
  print(`${name.padEnd(22)} data=${MB(s.size).padStart(6)} MB  disk=${MB(s.storageSize).padStart(6)} MB  (${(100 * s.storageSize / base).toFixed(1).padStart(5)}% so với none)  nạp=${String(loadMs).padStart(5)} ms`);
}

print("\n==== 2.4 Đọc toàn bộ collection (full scan) với regex trên description ====");
for (const { name } of rows) {
  const c = db.getCollection(name);
  c.countDocuments({ description: /bảo hành 12/ });
  let total = 0, n = 0;
  for (let i = 0; i < 5; i++) { const t = Date.now(); n = c.countDocuments({ description: /bảo hành 12/ }); total += Date.now() - t; }
  print(`${name.padEnd(22)} rows=${n}  avg=${(total / 5).toFixed(1).padStart(7)} ms`);
}
print("\nGhi chú: dữ liệu trong cache WiredTiger luôn ở dạng GIẢI NÉN; nén chỉ áp dụng khi ghi xuống đĩa.");
