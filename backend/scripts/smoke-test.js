// Kiểm tra nhanh các API chính. Chạy khi backend đang bật: npm run smoke (ở thư mục gốc)
// Mỗi thành viên thêm các case cho chức năng của mình vào cuối file.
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
