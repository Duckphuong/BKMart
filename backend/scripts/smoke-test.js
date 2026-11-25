// Kiểm tra nhanh các API chính. Chạy khi backend đang bật: npm run smoke (ở thư mục gốc)
// Mỗi thành viên thêm các case cho chức năng của mình vào cuối file.
import oracledb from "oracledb";
import { env } from "../src/config/env.js";

const BASE = process.env.API_URL || "http://localhost:4000/api";
let passed = 0, failed = 0;

async function call(method, path, { body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n      ${err.message}`);
  }
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Seed supplies this account; later legitimate products must not break the test.
// Count independently in Oracle instead of trusting API totals or assuming 40 rows.
async function sellerProductCounts() {
  const { user, password, connectString } = env.oracle;
  const conn = await oracledb.getConnection({ user, password, connectString });
  try {
    const result = await conn.execute(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN p.status = 'ACTIVE' AND INSTR(UPPER(p.name), UPPER(:keyword)) > 0
                       THEN 1 ELSE 0 END) AS filtered_total
         FROM products p
        WHERE p.shop_id = (
          SELECT s.shop_id FROM shops s JOIN users u ON u.user_id = s.owner_id
           WHERE u.email = :email
        )`,
      { email: "seller1@bkmart.vn", keyword: "a" },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
    return { total: result.rows[0].TOTAL, filteredTotal: result.rows[0].FILTERED_TOTAL ?? 0 };
  } finally { await conn.close(); }
}

console.log(`Smoke test ${BASE}\n`);

await check("GET /health: cả 2 DB đều up, Mongo là PRIMARY", async () => {
  const r = await call("GET", "/health");
  expect(r.status === 200, `status ${r.status} ${JSON.stringify(r.data)}`);
  expect(r.data.oracle.up && r.data.mongo.up && r.data.mongo.isPrimary, JSON.stringify(r.data));
});

await check("GET /categories: trả cây 8 danh mục gốc, có danh mục con", async () => {
  const r = await call("GET", "/categories");
  expect(r.status === 200 && r.data.length === 8, `status ${r.status}, ${r.data?.length} gốc`);
  expect(r.data.every((c) => c.children.length > 0), "có danh mục gốc không có con");
});

await check("GET /categories/laptop: có breadcrumb cha -> con", async () => {
  const r = await call("GET", "/categories/laptop");
  expect(r.status === 200, `status ${r.status}`);
  expect(r.data.breadcrumb.map((b) => b.slug).join(">") === "may-tinh-laptop>laptop", JSON.stringify(r.data.breadcrumb));
});

await check("GET /categories/<mọi slug>: danh mục cha và con đều trả đủ children + breadcrumb", async () => {
  const tree = (await call("GET", "/categories")).data;
  const slugs = tree.flatMap((r) => [r.slug, ...r.children.map((c) => c.slug)]);
  for (const slug of slugs) {
    const r = await call("GET", `/categories/${slug}`);
    expect(r.status === 200 && Array.isArray(r.data.children) && r.data.breadcrumb.length >= 1, `${slug}: ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
  }
});

await check("GET /categories/khong-ton-tai -> 404", async () => {
  const r = await call("GET", "/categories/khong-ton-tai");
  expect(r.status === 404 && r.data.error.code === "NOT_FOUND", `status ${r.status}`);
});

let buyerToken;
await check("POST /auth/login buyer1 -> token", async () => {
  const r = await call("POST", "/auth/login", { body: { email: "buyer1@bkmart.vn", password: "123456" } });
  expect(r.status === 200 && r.data.token && r.data.user.role === "BUYER", `status ${r.status} ${JSON.stringify(r.data)}`);
  expect(!("passwordHash" in r.data.user), "lộ passwordHash ra client");
  buyerToken = r.data.token;
});

await check("POST /auth/login seller1 -> có thông tin shop", async () => {
  const r = await call("POST", "/auth/login", { body: { email: "seller1@bkmart.vn", password: "123456" } });
  expect(r.status === 200 && r.data.user.role === "SELLER" && r.data.user.shop?.id, JSON.stringify(r.data.user));
});

await check("POST /auth/login sai mật khẩu -> 401", async () => {
  const r = await call("POST", "/auth/login", { body: { email: "buyer1@bkmart.vn", password: "sai-mat-khau" } });
  expect(r.status === 401, `status ${r.status}`);
});

await check("GET /auth/me có token -> đúng user", async () => {
  const r = await call("GET", "/auth/me", { token: buyerToken });
  expect(r.status === 200 && r.data.email === "buyer1@bkmart.vn", `status ${r.status}`);
});

await check("GET /auth/me không token -> 401", async () => {
  const r = await call("GET", "/auth/me");
  expect(r.status === 401, `status ${r.status}`);
});

await check("POST /auth/register dữ liệu sai -> 400 kèm chi tiết từng trường", async () => {
  const r = await call("POST", "/auth/register", { body: { email: "abc", password: "1", fullName: "" } });
  expect(r.status === 400 && r.data.error.details.length >= 3, JSON.stringify(r.data));
});

await check("POST /auth/register mới -> 201, đăng ký lại cùng email -> 409", async () => {
  const email = `smoke${Date.now()}@test.vn`;
  const body = { email, password: "123456", fullName: "Người Dùng Thử", phone: "0901234567" };
  const r1 = await call("POST", "/auth/register", { body });
  expect(r1.status === 201 && r1.data.user.role === "BUYER", `lần 1: ${r1.status} ${JSON.stringify(r1.data)}`);
  const r2 = await call("POST", "/auth/register", { body });
  expect(r2.status === 409, `lần 2: ${r2.status}`);
});

await check("Route không tồn tại -> 404 ROUTE_NOT_FOUND", async () => {
  const r = await call("GET", "/khong-co");
  expect(r.status === 404 && r.data.error.code === "ROUTE_NOT_FOUND", `status ${r.status}`);
});

// ---- TV1/TV2/TV3/TV4: thêm test cho chức năng của mình bên dưới ----

// ======================= TV1 · topic 01 + 06 trong app =======================
const adminTk = (await call("POST", "/auth/login", { body: { email: "admin@bkmart.vn", password: "123456" } })).data.token;

await check("Storage: dung lượng bảng Oracle + collection Mongo của ứng dụng", async () => {
  const r = await call("GET", "/admin/storage", { token: adminTk });
  const names = r.data?.oracle?.tables.map((t) => t.tableName) || [];
  expect(r.status === 200 && names.includes("ORDERS") && !names.some((n) => n.startsWith("EXP") || n.startsWith("SYS_")), `${r.status} ${names}`);
  expect(r.data.mongo.collections.some((c) => c.collection === "product_details" && c.compressor === "snappy"), "thiếu Mongo stats");
});

await check("Flashback Query: ORDERS 5 phút trước; tên bảng lạ -> 400", async () => {
  const ok = await call("GET", "/admin/storage/flashback?table=orders&minutesAgo=5", { token: adminTk });
  expect(ok.status === 200 && typeof ok.data.pastCount === "number", `${ok.status} ${JSON.stringify(ok.data)}`);
  const bad = await call("GET", "/admin/storage/flashback?table=users%20where%201=1&minutesAgo=5", { token: adminTk });
  expect(bad.status === 400, `tên bảng lạ: ${bad.status}`);
});

await check("Storage/Backup: người mua gọi -> 403", async () => {
  const r = await call("GET", "/admin/storage/backups", { token: buyerToken });
  expect(r.status === 403, `status ${r.status}`);
});

// ======================= TV1 · F1 + F2 =======================
const login = async (email) => (await call("POST", "/auth/login", { body: { email, password: "123456" } })).data.token;
const [sellerToken, adminToken, seller2Token] = await Promise.all([login("seller1@bkmart.vn"), login("admin@bkmart.vn"), login("seller2@bkmart.vn")]);
const laptopCat = (await call("GET", "/categories/laptop")).data;
const sampleProduct = {
  name: "Laptop Smoke Test 14 inch", categoryId: laptopCat.id, price: 15990000, stock: 12,
  description: "Sản phẩm tạo bởi smoke test", attributes: { cpu: "Intel Core i5-1335U", ram: "16GB", weightKg: 1.4 },
  images: ["https://picsum.photos/seed/smoke/800/800"],
  variants: [{ options: { color: "Bạc" }, priceDelta: 0 }, { options: { color: "Xám" }, priceDelta: 200000 }],
  tags: ["laptop", "Smoke"],
};

await check("F1 GET /seller/products: summary khớp số sản phẩm thật trong Oracle + phân trang", async () => {
  const r = await call("GET", "/seller/products?pageSize=5&sort=bestSelling", { token: sellerToken });
  const expected = await sellerProductCounts();
  expect(r.status === 200 && r.data.items.length === 5 && r.data.summary.total === expected.total && r.data.total === expected.total,
    `${r.status} expected Oracle total=${expected.total}, API total=${r.data?.total}, summary=${r.data?.summary?.total}`);
  expect(r.data.items.every((product, index, items) => index === 0 || items[index - 1].soldCount >= product.soldCount), "sort bestSelling sai");
});

await check("F1 GET /seller/products lọc kết hợp (status + q) chỉ trả đúng điều kiện", async () => {
  const r = await call("GET", "/seller/products?status=ACTIVE&q=a&pageSize=100", { token: sellerToken });
  const expected = await sellerProductCounts();
  expect(r.status === 200 && r.data.total === expected.filteredTotal && r.data.items.length === Math.min(100, expected.filteredTotal)
    && r.data.items.every((p) => p.status === "ACTIVE" && /a/i.test(p.name)),
    `${r.status} expected Oracle filtered=${expected.filteredTotal}, API total=${r.data?.total}, items=${r.data?.items?.length}`);
});

await check("F1 gợi ý thuộc tính danh mục Laptop lấy từ Mongo (cpu, ram, ...)", async () => {
  const r = await call("GET", `/seller/products/attribute-suggestions?categoryId=${laptopCat.id}`, { token: sellerToken });
  const keys = r.data.attributes?.map((a) => a.key) || [];
  expect(r.status === 200 && keys.includes("cpu") && keys.includes("ram"), `${r.status} ${keys}`);
});

await check("F1 người mua gọi API người bán -> 403", async () => {
  const r = await call("GET", "/seller/products", { token: buyerToken });
  expect(r.status === 403, `status ${r.status}`);
});

await check("F1 tên thuộc tính bắt đầu bằng $ -> 400 (chặn NoSQL injection)", async () => {
  const r = await call("POST", "/seller/products", { token: sellerToken, body: { ...sampleProduct, attributes: { $where: "1" } } });
  expect(r.status === 400, `status ${r.status}`);
});

await check("F1 chọn danh mục cha (không phải lá) -> 400", async () => {
  const r = await call("POST", "/seller/products", { token: sellerToken, body: { ...sampleProduct, categoryId: laptopCat.breadcrumb[0].id } });
  expect(r.status === 400, `status ${r.status}`);
});

await check("F1 thêm -> sửa -> ẩn -> xóa sản phẩm, dữ liệu khớp ở cả Oracle và Mongo", async () => {
  const created = await call("POST", "/seller/products", { token: sellerToken, body: sampleProduct });
  expect(created.status === 201, `tạo: ${created.status} ${JSON.stringify(created.data)}`);
  const id = created.data.productId;
  expect(created.data.details.attributes.cpu === "Intel Core i5-1335U" && created.data.details.variants.length === 2, "Mongo details sai");
  expect(created.data.details.variants[1].sku === `${id}-XAM`, `sku ${created.data.details.variants[1].sku}`);

  const updated = await call("PUT", `/seller/products/${id}`, { token: sellerToken, body: { ...sampleProduct, price: 14990000, attributes: { cpu: "AMD Ryzen 7 8845HS" } } });
  expect(updated.status === 200 && updated.data.price === 14990000 && updated.data.details.attributes.cpu === "AMD Ryzen 7 8845HS" && !("ram" in updated.data.details.attributes), "sửa sai");

  const hidden = await call("PATCH", `/seller/products/${id}/status`, { token: sellerToken, body: { status: "HIDDEN" } });
  expect(hidden.status === 200 && hidden.data.status === "HIDDEN", `ẩn: ${hidden.status}`);

  const other = await call("GET", `/seller/products/${id}`, { token: seller2Token });
  expect(other.status === 404, `shop khác xem được: ${other.status}`);

  const del = await call("DELETE", `/seller/products/${id}`, { token: sellerToken });
  expect(del.status === 204, `xóa: ${del.status}`);
  const gone = await call("GET", `/seller/products/${id}`, { token: sellerToken });
  expect(gone.status === 404, `sau khi xóa: ${gone.status}`);
});

await check("F1 xóa sản phẩm đã có đơn hàng -> 409", async () => {
  const best = (await call("GET", "/seller/products?sort=bestSelling&pageSize=1", { token: sellerToken })).data.items[0];
  const r = await call("DELETE", `/seller/products/${best.productId}`, { token: sellerToken });
  expect(r.status === 409, `status ${r.status}`);
});

await check("F2 admin thêm/sửa/xóa danh mục; chặn cấp 3; chặn xóa danh mục còn sản phẩm", async () => {
  const root = laptopCat.breadcrumb[0];
  const c1 = await call("POST", "/categories", { token: adminToken, body: { name: `Màn hình smoke ${Date.now()}`, parentId: root.id } });
  expect(c1.status === 201 && c1.data.slug.startsWith("man-hinh-smoke"), `tạo: ${c1.status} ${JSON.stringify(c1.data)}`);
  const lvl3 = await call("POST", "/categories", { token: adminToken, body: { name: "Cấp ba", parentId: c1.data.categoryId } });
  expect(lvl3.status === 400, `cấp 3: ${lvl3.status}`);
  const dup = await call("POST", "/categories", { token: adminToken, body: { name: "Laptop", slug: "laptop", parentId: root.id } });
  expect(dup.status === 409, `trùng slug: ${dup.status}`);
  const upd = await call("PUT", `/categories/${c1.data.categoryId}`, { token: adminToken, body: { name: "Màn hình máy tính smoke", slug: `mh-smoke-${Date.now()}`, parentId: root.id } });
  expect(upd.status === 200 && upd.data.name === "Màn hình máy tính smoke", `sửa: ${upd.status}`);
  const inUse = await call("DELETE", `/categories/${laptopCat.id}`, { token: adminToken });
  expect(inUse.status === 409 && inUse.data.error.details.productCount > 0, `xóa laptop: ${inUse.status}`);
  const del = await call("DELETE", `/categories/${c1.data.categoryId}`, { token: adminToken });
  expect(del.status === 204, `xóa: ${del.status}`);
  const notAdmin = await call("POST", "/categories", { token: sellerToken, body: { name: "Hack" } });
  expect(notAdmin.status === 403, `seller tạo danh mục: ${notAdmin.status}`);
});

await check("F2 admin xem shop sắp theo doanh thu (JOIN + GROUP BY)", async () => {
  const r = await call("GET", "/admin/shops?sort=revenue&pageSize=5", { token: adminToken });
  expect(r.status === 200 && r.data.items.length === 5 && r.data.total >= 50, `${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  expect(r.data.items[0].revenue >= r.data.items[4].revenue && r.data.items[0].ownerEmail, "sort/ownerEmail sai");
});

await check("F2 admin khóa shop -> seller của shop đó không thêm được sản phẩm; mở lại thì được", async () => {
  const me2 = (await call("GET", "/auth/me", { token: seller2Token })).data;
  const lock = await call("PATCH", `/admin/shops/${me2.shop.id}/status`, { token: adminToken, body: { status: "LOCKED" } });
  expect(lock.status === 200 && lock.data.status === "LOCKED", `khóa: ${lock.status}`);
  const blocked = await call("POST", "/seller/products", { token: seller2Token, body: sampleProduct });
  const unlock = await call("PATCH", `/admin/shops/${me2.shop.id}/status`, { token: adminToken, body: { status: "ACTIVE" } });
  expect(blocked.status === 403, `seller shop bị khóa vẫn thêm được: ${blocked.status}`);
  expect(unlock.status === 200 && unlock.data.status === "ACTIVE", `mở: ${unlock.status}`);
});

await check("F2 người mua mở shop -> role SELLER + token mới; trùng tên shop -> 409", async () => {
  const email = `newshop${Date.now()}@test.vn`;
  const reg = await call("POST", "/auth/register", { body: { email, password: "123456", fullName: "Chủ Shop Mới" } });
  const name = `Shop Smoke ${Date.now()}`;
  const r = await call("POST", "/shops", { token: reg.data.token, body: { name, address: "268 Lý Thường Kiệt" } });
  expect(r.status === 201 && r.data.user.role === "SELLER" && r.data.user.shop?.name === name, `${r.status} ${JSON.stringify(r.data)}`);
  const list = await call("GET", "/seller/products", { token: r.data.token });
  expect(list.status === 200 && list.data.total === 0, `shop mới: ${list.status}`);
  const reg2 = await call("POST", "/auth/register", { body: { email: `x${email}`, password: "123456", fullName: "Người Thứ Hai" } });
  const dup = await call("POST", "/shops", { token: reg2.data.token, body: { name: name.toUpperCase() } });
  expect(dup.status === 409, `trùng tên: ${dup.status}`);
  const again = await call("POST", "/shops", { token: r.data.token, body: { name: "Shop thứ hai" } });
  expect(again.status === 403, `seller mở shop lần 2: ${again.status}`);
});

// ======================= TV3 · F5 giỏ hàng =======================
let cartSmokeProductId;
let cartSmokeShopId;
let cartBaselineCount = 0;
const cartSmokeProduct = {
  ...sampleProduct,
  name: `Sản phẩm Cart Smoke ${Date.now()}`,
  price: 123000,
  stock: 3,
  description: "Sản phẩm tạm để kiểm tra API giỏ hàng; được xóa ở cuối smoke test",
  images: ["https://picsum.photos/seed/cart-smoke/800/800"],
  variants: [],
  tags: ["cart-smoke"],
};

await check("F5 GET /cart không token -> 401", async () => {
  const r = await call("GET", "/cart");
  expect(r.status === 401 && r.data.error.code === "UNAUTHORIZED", `status ${r.status} ${JSON.stringify(r.data)}`);
});

await check("F5 thêm món rồi GET: trả item đúng và gom theo shop", async () => {
  const before = await call("GET", "/cart", { token: buyerToken });
  expect(before.status === 200, `GET trước: ${before.status} ${JSON.stringify(before.data)}`);
  cartBaselineCount = before.data.summary.itemCount;

  const created = await call("POST", "/seller/products", { token: sellerToken, body: cartSmokeProduct });
  cartSmokeProductId = created.data?.productId;
  cartSmokeShopId = created.data?.shopId;
  expect(created.status === 201 && cartSmokeProductId && cartSmokeShopId, `tạo SP: ${created.status} ${JSON.stringify(created.data)}`);

  const added = await call("POST", "/cart/items", {
    token: buyerToken,
    body: { productId: cartSmokeProductId, quantity: 2 },
  });
  expect(added.status === 201, `thêm cart: ${added.status} ${JSON.stringify(added.data)}`);

  const got = await call("GET", "/cart", { token: buyerToken });
  const shop = got.data?.shops?.find((x) => x.shopId === cartSmokeShopId);
  const item = shop?.items?.find((x) => x.productId === cartSmokeProductId);
  expect(got.status === 200 && shop && item, `GET cart: ${got.status} ${JSON.stringify(got.data)}`);
  expect(item.quantity === 2 && item.stock === 3 && item.available && item.selected, JSON.stringify(item));
  expect(got.data.summary.itemCount === cartBaselineCount + 2, `itemCount ${got.data.summary.itemCount}, baseline ${cartBaselineCount}`);
});

await check("F5 hai POST đồng thời không trùng document/item và không lộ Mongo 11000", async () => {
  expect(cartSmokeProductId, "test tạo sản phẩm cart trước đó chưa thành công");
  const responses = await Promise.all([
    call("POST", "/cart/items", { token: sellerToken, body: { productId: cartSmokeProductId, quantity: 1 } }),
    call("POST", "/cart/items", { token: sellerToken, body: { productId: cartSmokeProductId, quantity: 1 } }),
  ]);
  expect(responses.every((r) => r.status === 200 || r.status === 201), JSON.stringify(responses));
  expect(responses.some((r) => r.status === 201), `không có request tạo item: ${responses.map((r) => r.status)}`);

  const got = await call("GET", "/cart", { token: sellerToken });
  const matches = (got.data?.shops || []).flatMap((shop) => shop.items || [])
    .filter((item) => item.productId === cartSmokeProductId);
  expect(got.status === 200 && matches.length === 1 && matches[0].quantity === 2, `${got.status} ${JSON.stringify(matches)}`);
  const removed = await call("DELETE", `/cart/items/${cartSmokeProductId}`, { token: sellerToken });
  expect(removed.status === 204, `dọn cart seller: ${removed.status}`);
});

await check("F5 PATCH cùng lúc quantity + selected bằng $set/arrayFilters", async () => {
  expect(cartSmokeProductId, "test tạo sản phẩm cart trước đó chưa thành công");
  const r = await call("PATCH", `/cart/items/${cartSmokeProductId}`, {
    token: buyerToken,
    body: { quantity: 3, selected: false },
  });
  const item = (r.data?.shops || []).flatMap((shop) => shop.items || [])
    .find((x) => x.productId === cartSmokeProductId);
  expect(r.status === 200 && item?.quantity === 3 && item.selected === false, `${r.status} ${JSON.stringify(item)}`);
  expect(r.data.summary.itemCount === cartBaselineCount + 3, `itemCount ${r.data.summary.itemCount}`);
});

await check("F5 PATCH số lượng vượt tồn kho -> 409 và không làm đổi cart", async () => {
  expect(cartSmokeProductId, "test tạo sản phẩm cart trước đó chưa thành công");
  const bad = await call("PATCH", `/cart/items/${cartSmokeProductId}`, {
    token: buyerToken,
    body: { quantity: 4, selected: true },
  });
  expect(bad.status === 409 && bad.data.error.details.stock === 3, `${bad.status} ${JSON.stringify(bad.data)}`);

  const got = await call("GET", "/cart", { token: buyerToken });
  const item = (got.data?.shops || []).flatMap((shop) => shop.items || [])
    .find((x) => x.productId === cartSmokeProductId);
  expect(item?.quantity === 3 && item.selected === false, JSON.stringify(item));
});

await check("F5 DELETE item -> 204, cart và sản phẩm test được dọn sạch", async () => {
  expect(cartSmokeProductId, "test tạo sản phẩm cart trước đó chưa thành công");
  const removed = await call("DELETE", `/cart/items/${cartSmokeProductId}`, { token: buyerToken });
  const after = await call("GET", "/cart", { token: buyerToken });
  const productRemoved = await call("DELETE", `/seller/products/${cartSmokeProductId}`, { token: sellerToken });
  const remains = (after.data?.shops || []).flatMap((shop) => shop.items || [])
    .some((item) => item.productId === cartSmokeProductId);
  expect(removed.status === 204, `xóa cart: ${removed.status} ${JSON.stringify(removed.data)}`);
  expect(after.status === 200 && !remains && after.data.summary.itemCount === cartBaselineCount,
    `cart sau xóa: ${after.status} ${JSON.stringify(after.data)}`);
  expect(productRemoved.status === 204, `dọn sản phẩm: ${productRemoved.status} ${JSON.stringify(productRemoved.data)}`);
});

// ===== TV2 · F3 + F4 =====
let activeProductId;
await check("F3 GET /products: phân trang + sắp xếp bán chạy (popular)", async () => {
  const r = await call("GET", "/products?sort=popular&pageSize=10");
  expect(r.status === 200 && r.data.items.length === 10 && r.data.total > 1000, `${r.status} total=${r.data?.total}`);
  expect(r.data.items[0].soldCount >= r.data.items[9].soldCount, "sort popular sai");
  activeProductId = r.data.items[0].productId;
});

await check("F3 GET /products: lọc danh mục cha tự lấy sản phẩm của mọi danh mục con", async () => {
  const rootCatId = laptopCat.breadcrumb[0].id;
  const rRoot = await call("GET", `/products?categoryId=${rootCatId}&pageSize=5`);
  const rChild = await call("GET", `/products?categoryId=${laptopCat.id}&pageSize=5`);
  expect(rRoot.status === 200 && rChild.status === 200, "status lỗi");
  expect(rRoot.data.total >= rChild.data.total && rChild.data.total > 0, `root=${rRoot.data.total}, child=${rChild.data.total}`);
});

await check("F3 GET /products: lọc kết hợp (q + minPrice + maxPrice + minRating + inStock + sort=priceAsc)", async () => {
  const r = await call("GET", "/products?q=laptop&minPrice=100000&maxPrice=50000000&minRating=3&inStock=1&sort=priceAsc&pageSize=20");
  expect(r.status === 200 && r.data.items.length > 0, `${r.status} count=${r.data?.items?.length}`);
  for (let i = 0; i < r.data.items.length; i++) {
    const p = r.data.items[i];
    expect(p.price >= 100000 && p.price <= 50000000 && p.ratingAvg >= 3 && p.stock > 0, `sản phẩm không thỏa lọc: ${JSON.stringify(p)}`);
    if (i > 0) expect(p.price >= r.data.items[i - 1].price, "sort priceAsc sai");
  }
});

await check("F4 GET /products/:id: trả thông tin sản phẩm (Oracle) + details (Mongo) + shop + breadcrumb + reviewSummary", async () => {
  const r = await call("GET", `/products/${activeProductId}`, { token: buyerToken });
  expect(r.status === 200 && r.data.productId === activeProductId && r.data.shop?.id && r.data.details, `${r.status}`);
  expect(Array.isArray(r.data.breadcrumb) && r.data.breadcrumb.length >= 1, "thiếu breadcrumb");
  expect(r.data.reviewSummary && typeof r.data.reviewSummary.distribution === "object", "thiếu reviewSummary");
});

await check("F4 GET /products/:id/reviews: trả danh sách đánh giá + phân bố 1..5 sao ($group)", async () => {
  const r = await call("GET", `/products/${activeProductId}/reviews?pageSize=5`);
  expect(r.status === 200 && Array.isArray(r.data.items) && r.data.summary?.distribution, `${r.status}`);
  const distSum = Object.values(r.data.summary.distribution).reduce((a, b) => a + b, 0);
  expect(distSum === r.data.summary.ratingCount, `distSum=${distSum} != ratingCount=${r.data.summary.ratingCount}`);
});

await check("F4 POST /products/:id/reviews: người chưa từng mua sản phẩm bị chặn 403", async () => {
  const freshEmail = `noreview${Date.now()}@test.vn`;
  const freshUser = await call("POST", "/auth/register", { body: { email: freshEmail, password: "123456", fullName: "Chưa Mua Hàng" } });
  const r = await call("POST", `/products/${activeProductId}/reviews`, {
    token: freshUser.data.token,
    body: { rating: 5, comment: "Đánh giá khi chưa mua hàng phải bị chặn" },
  });
  expect(r.status === 403, `status=${r.status} ${JSON.stringify(r.data)}`);
});

await check("F4 POST /products/:id/reviews: người mua có đơn DELIVERED gửi đánh giá -> 201, đánh giá trùng đơn -> 409", async () => {
  let targetProduct = null;
  for (let pid = 1; pid <= 100; pid++) {
    const r = await call("GET", `/products/${pid}`, { token: buyerToken });
    if (r.status === 200 && r.data.reviewEligibility?.canReview) {
      targetProduct = r.data;
      break;
    }
  }
  expect(Boolean(targetProduct), "buyer1 không còn đơn DELIVERED nào chưa review trong 100 sản phẩm đầu");
  const orderId = targetProduct.reviewEligibility.eligibleOrderIds[0];
  const postRes = await call("POST", `/products/${targetProduct.productId}/reviews`, {
    token: buyerToken,
    body: { rating: 5, comment: "Sản phẩm rất tốt, giao hàng nhanh đúng hẹn!", orderId },
  });
  expect(postRes.status === 201 && postRes.data.summary.ratingCount >= 1, `${postRes.status} ${JSON.stringify(postRes.data)}`);
  const dupRes = await call("POST", `/products/${targetProduct.productId}/reviews`, {
    token: buyerToken,
    body: { rating: 4, comment: "Đánh giá trùng cùng đơn hàng phải báo 409", orderId },
  });
  expect(dupRes.status === 409, `trùng đơn: ${dupRes.status}`);
});

// ===== TV4 · F8 flash sale + F9 thống kê =====
const tv4Admin = (await call("POST", "/auth/login", { body: { email: "admin@bkmart.vn", password: "123456" } })).data.token;
const tv4Seller = (await call("POST", "/auth/login", { body: { email: "seller1@bkmart.vn", password: "123456" } })).data.token;
const tv4Register = async (tag) => (await call("POST", "/auth/register", {
  body: { email: `tv4${tag}${Date.now()}${Math.floor(Math.random() * 1e6)}@test.vn`, password: "123456", fullName: `TV4 Smoke ${tag}` },
})).data.token;
const tv4BuyBody = { receiverPhone: "0901234567", shippingAddress: "268 Lý Thường Kiệt, Q.10, TP.HCM" };

await check("F8 GET /flash-sales/current: có running + upcoming, remaining = quantity - sold", async () => {
  const r = await call("GET", "/flash-sales/current");
  expect(r.status === 200 && Array.isArray(r.data.running) && Array.isArray(r.data.upcoming), `${r.status} ${JSON.stringify(r.data).slice(0, 150)}`);
  expect(r.data.running.every((s) => s.status === "RUNNING" && s.remaining === s.quantity - s.sold), "remaining sai");
});

await check("F8 POST /admin/flash-sales: người mua gọi -> 403; giá sale >= giá gốc -> 400", async () => {
  const forbidden = await call("POST", "/admin/flash-sales", { token: buyerToken, body: {} });
  expect(forbidden.status === 403, `buyer: ${forbidden.status}`);
  const p = (await call("GET", "/products?inStock=1&pageSize=1")).data.items[0];
  const bad = await call("POST", "/admin/flash-sales", { token: tv4Admin, body: {
    productId: p.productId, salePrice: p.price, quantity: 1,
    startAt: new Date().toISOString(), endAt: new Date(Date.now() + 3600e3).toISOString() } });
  expect(bad.status === 400 && bad.data.error.details.some((d) => d.field === "salePrice"), `${bad.status} ${JSON.stringify(bad.data)}`);
});

await check("F8 2 người mua cùng lúc đợt 1 suất -> đúng 1 thành công, sold = 1; mua lại -> 409", async () => {
  const items = (await call("GET", "/products?inStock=1&sort=newest&pageSize=50")).data.items.filter((p) => p.stock >= 2 && p.price >= 2000);
  let sale;
  for (const p of items) {
    const r = await call("POST", "/admin/flash-sales", { token: tv4Admin, body: {
      productId: p.productId, salePrice: Math.floor(p.price / 2000) * 1000 || 1000, quantity: 1,
      startAt: new Date(Date.now() - 1000).toISOString(), endAt: new Date(Date.now() + 3600e3).toISOString() } });
    if (r.status === 201) { sale = r.data; break; }
  }
  expect(sale, "không tạo được đợt flash sale để test");
  const [a, b] = await Promise.all([tv4Register("a"), tv4Register("b")]);
  const res = await Promise.all([a, b].map((token) => call("POST", `/flash-sales/${sale.flashSaleId}/buy`, { token, body: tv4BuyBody })));
  const codes = res.map((r) => r.status).sort();
  expect(codes[0] === 201 && codes[1] === 409, `status = ${codes} ${JSON.stringify(res.map((r) => r.data))}`);
  const after = (await call("GET", `/flash-sales/${sale.flashSaleId}`)).data;
  expect(after.sold === 1 && after.remaining === 0, `sold=${after.sold}`);
  const winner = res[0].status === 201 ? a : b;
  const again = await call("POST", `/flash-sales/${sale.flashSaleId}/buy`, { token: winner, body: tv4BuyBody });
  expect(again.status === 409, `mua lại: ${again.status}`);
  const del = await call("DELETE", `/admin/flash-sales/${sale.flashSaleId}`, { token: tv4Admin });
  expect(del.status === 409, `xóa đợt đã bán: ${del.status}`);
});

await check("F9 /stats/admin/revenue: tổng các tháng = totalRevenue, đủ 12 tháng", async () => {
  const r = await call("GET", "/stats/admin/revenue?months=12", { token: tv4Admin });
  expect(r.status === 200 && r.data.items.length === 12, `${r.status} ${r.data?.items?.length}`);
  const sum = r.data.items.reduce((s, m) => s + m.revenue, 0);
  expect(sum === r.data.totalRevenue && sum > 0, `sum=${sum} total=${r.data.totalRevenue}`);
});

await check("F9 /stats/admin/top-products: mọi sản phẩm đều bán > mức trung bình (subquery)", async () => {
  const r = await call("GET", "/stats/admin/top-products?limit=10", { token: tv4Admin });
  expect(r.status === 200 && r.data.items.length > 0, `${r.status}`);
  expect(r.data.items.every((p) => p.soldQty > r.data.avgQty), `avg=${r.data.avgQty}`);
});

await check("F9 /stats/admin/inactive-buyers: người mới đăng ký nằm trong danh sách NOT EXISTS", async () => {
  await tv4Register("inactive");
  const r = await call("GET", "/stats/admin/inactive-buyers?pageSize=5", { token: tv4Admin });
  expect(r.status === 200 && r.data.total >= 1 && r.data.items[0].email.startsWith("tv4inactive"), `${r.status} ${JSON.stringify(r.data.items?.[0])}`);
});

await check("F9 /stats/admin/top-shops + summary: doanh thu giảm dần, có số liệu nhanh", async () => {
  const [shops, sum] = await Promise.all([
    call("GET", "/stats/admin/top-shops?limit=5", { token: tv4Admin }),
    call("GET", "/stats/admin/summary", { token: tv4Admin }),
  ]);
  expect(shops.status === 200 && shops.data.items.every((s, i, a) => i === 0 || a[i - 1].revenue >= s.revenue), "top-shops sai thứ tự");
  expect(sum.status === 200 && sum.data.activeShops > 0 && typeof sum.data.ordersByStatus === "object", JSON.stringify(sum.data));
});

await check("F9 /stats/shop/*: seller xem được shop mình; người mua -> 403", async () => {
  const [sum, rev, top, denied] = await Promise.all([
    call("GET", "/stats/shop/summary", { token: tv4Seller }),
    call("GET", "/stats/shop/revenue?from=2025-01&to=2026-12", { token: tv4Seller }),
    call("GET", "/stats/shop/top-products", { token: tv4Seller }),
    call("GET", "/stats/shop/summary", { token: buyerToken }),
  ]);
  expect(sum.status === 200 && sum.data.shopName, `summary ${sum.status}`);
  expect(rev.status === 200 && rev.data.items.length === 24, `revenue ${rev.status} ${rev.data?.items?.length}`);
  expect(top.status === 200 && top.data.items.every((p) => p.soldQty > top.data.avgQty), `top ${top.status}`);
  expect(denied.status === 403, `buyer: ${denied.status}`);
});

// ===== TV3 · F6 đặt hàng + F7 đơn hàng =====
// F6/F7 dùng fixture biệt lập, kiểm tra transaction bằng dữ liệu thật trong cả hai DB.
const { runOrderSmoke } = await import("./order-smoke.js");
await runOrderSmoke({ call, check, expect });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
