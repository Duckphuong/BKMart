// =====================================================================
// Topic 04 · Load test QUA API THẬT của BKMart: 200 người mua bấm "Mua ngay" cùng lúc 1 đợt flash sale.
// Chứng minh "đưa topic vào ứng dụng": API POST /api/flash-sales/:id/buy không bán quá số suất.
//
//   npm run dev:backend   (terminal khác)
//   node topics/04-concurrency/load/flash-sale.mjs                    200 người, 10 suất
//   node topics/04-concurrency/load/flash-sale.mjs --users=300 --qty=20
//
// Script tự: đăng nhập admin -> tạo 1 đợt flash sale mới (bắt đầu ngay) -> đăng ký N tài khoản người mua
// -> bắn N request mua đồng thời (+ 1 người bấm 5 lần cùng lúc) -> kiểm tra số đơn và sold.
// Kết quả: topics/04-concurrency/results/flash-sale-api.csv
// =====================================================================
import { writeCsv } from "../../_tools/bench.mjs";

const arg = (name, def) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? def);
const USERS = arg("users", 200);
const QTY = arg("qty", 10);
const BASE = process.env.API_URL || "http://localhost:4000/api";

async function call(method, path, { body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const must = (r, what) => {
  if (r.status >= 400) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};

// 1. Admin tạo đợt flash sale mới cho 1 sản phẩm còn đủ hàng và chưa có đợt trùng giờ
const admin = must(await call("POST", "/auth/login", { body: { email: "admin@bkmart.vn", password: "123456" } }), "login admin").token;
const list = must(await call("GET", `/products?inStock=1&sort=bestSelling&pageSize=50`), "products").items;
let sale;
for (const p of list.filter((x) => x.stock >= QTY && x.price >= 2000)) {
  const r = await call("POST", "/admin/flash-sales", {
    token: admin,
    body: { productId: p.productId, salePrice: Math.floor(p.price / 2 / 1000) * 1000 || 1000, quantity: QTY,
      startAt: new Date(Date.now() - 1000).toISOString(), endAt: new Date(Date.now() + 3600 * 1000).toISOString() },
  });
  if (r.status === 201) { sale = r.data; break; }
}
if (!sale) throw new Error("Không tạo được đợt flash sale (không có sản phẩm phù hợp)");
console.log(`Đợt #${sale.flashSaleId}: "${sale.productName}" — ${QTY} suất, ${USERS} người mua đồng thời\n`);

// 2. Đăng ký N người mua (theo lô 25 để không quá tải bcrypt)
const stamp = Date.now();
const tokens = [];
for (let i = 0; i < USERS; i += 25) {
  const batch = await Promise.all(Array.from({ length: Math.min(25, USERS - i) }, (_, k) =>
    call("POST", "/auth/register", { body: { email: `fs${stamp}_${i + k}@load.test`, password: "123456", fullName: `Load Test ${i + k}` } })));
  for (const r of batch) tokens.push(must(r, "register").token);
}
console.log(`Đã tạo ${tokens.length} tài khoản. Bắn ${USERS} request cùng lúc...`);

// 3. Tất cả cùng mua
const body = { receiverPhone: "0901234567", shippingAddress: "268 Lý Thường Kiệt, Q.10, TP.HCM" };
const t0 = performance.now();
const results = await Promise.all(tokens.map(async (token) => {
  const s = performance.now();
  const r = await call("POST", `/flash-sales/${sale.flashSaleId}/buy`, { token, body });
  return { status: r.status, code: r.data?.error?.code, ms: performance.now() - s };
}));
const totalMs = performance.now() - t0;

// 4. Kiểm tra kết quả
const after = must(await call("GET", `/flash-sales/${sale.flashSaleId}`), "get sale");
const byStatus = results.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
const lat = results.map((r) => r.ms).sort((a, b) => a - b);
const p = (q) => lat[Math.min(lat.length - 1, Math.ceil(q * lat.length) - 1)].toFixed(0);
const success = byStatus[201] || 0;

console.log("\nPhân bố HTTP status:", byStatus);
console.log(`Thành công: ${success} | sold trong DB: ${after.sold}/${after.quantity} | còn lại: ${after.remaining}`);
console.log(`Tổng thời gian: ${totalMs.toFixed(0)} ms | throughput: ${(USERS / (totalMs / 1000)).toFixed(0)} req/s | latency p50=${p(0.5)} ms p95=${p(0.95)} ms`);
const ok = success === Math.min(QTY, USERS) && after.sold === success;
console.log(ok ? "\nĐÚNG: số đơn thành công = số suất, không oversell." : "\nSAI: số đơn thành công không khớp số suất!");

// 5. Một người bấm "Mua ngay" 5 lần cùng lúc ở 1 đợt mới -> PK (flash_sale_id, user_id) chỉ cho 1 lần
let doubleClick = "bỏ qua";
for (const pr of list.filter((x) => x.stock >= 5 && x.productId !== sale.productId)) {
  const r = await call("POST", "/admin/flash-sales", { token: admin, body: { productId: pr.productId, salePrice: Math.floor(pr.price / 2 / 1000) * 1000 || 1000, quantity: 5,
    startAt: new Date(Date.now() - 1000).toISOString(), endAt: new Date(Date.now() + 3600 * 1000).toISOString() } });
  if (r.status !== 201) continue;
  const clicks = await Promise.all(Array.from({ length: 5 }, () => call("POST", `/flash-sales/${r.data.flashSaleId}/buy`, { token: tokens[0], body })));
  const s2 = must(await call("GET", `/flash-sales/${r.data.flashSaleId}`), "get sale 2");
  doubleClick = `${clicks.filter((c) => c.status === 201).length} thành công / 5 lần bấm, sold=${s2.sold}`;
  console.log(`1 người bấm 5 lần cùng lúc: ${doubleClick}`);
  break;
}

writeCsv("04-concurrency", "flash-sale-api.csv", [{
  flashSaleId: sale.flashSaleId, users: USERS, qty: QTY, success, soldInDb: after.sold,
  rejected409: byStatus[409] || 0, otherErrors: USERS - success - (byStatus[409] || 0),
  totalMs: totalMs.toFixed(0), throughputReqPerSec: (USERS / (totalMs / 1000)).toFixed(0), p50Ms: p(0.5), p95Ms: p(0.95),
  correct: ok, doubleClick,
}]);
process.exit(ok ? 0 : 1);
