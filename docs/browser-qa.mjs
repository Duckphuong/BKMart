// Optional local browser QA. Install playwright-core in a TEMP directory and set
// PLAYWRIGHT_CORE_PATH to its index.mjs; this script changes no project dependencies.
// All API writes are limited to a dedicated buyer and newly-created QA products.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiUrl = process.env.QA_API_URL || "http://localhost:4001/api";
const uiUrl = process.env.QA_UI_URL || "http://127.0.0.1:5174";
for (const url of [apiUrl, uiUrl]) assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname), "QA only accepts local test servers");
assert.ok(process.env.PLAYWRIGHT_CORE_PATH, "Set PLAYWRIGHT_CORE_PATH to temporary playwright-core/index.mjs");
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_CORE_PATH).href);
const screenshotDir = path.join(root, "docs/report/screenshots");
await fs.mkdir(screenshotDir, { recursive: true });
let previous;
try { previous = JSON.parse(await fs.readFile(path.join(screenshotDir, "qa-results.json"), "utf8")); } catch {}
const resume = process.env.QA_RESUME === "1" && previous && !previous.fixtures?.checkoutId && previous.checks?.length === 0;
const continueOrders = process.env.QA_CONTINUE_ORDERS === "1" && Boolean(previous?.fixtures?.checkoutId);
const adminOnly = process.env.QA_ADMIN_ONLY === "1";
if (adminOnly) assert.ok(continueOrders, "QA_ADMIN_ONLY requires an existing QA checkout record");
const reuse = resume || continueOrders;
const runId = reuse ? previous.runId : Date.now();
const password = process.env.QA_DEMO_PASSWORD || "123456";
const record = { capturedAt: new Date().toISOString(), timeZone: "Asia/Ho_Chi_Minh", apiUrl, uiUrl,
  sessionStartedAt: new Date(runId).toISOString(),
  isolation: { oracle: "bkmart-verify-oracle:1522/FREEPDB1", mongo: "bkmart-verify-mongo:27018/bkmart_verify_f5f7" },
  runId, checks: continueOrders ? previous.checks : [], screenshots: continueOrders ? previous.screenshots : [], fixtures: reuse ? previous.fixtures : {}, browserErrors: [], status: "running",
  transport: process.env.QA_HTTP_BRIDGE === "1" ? "F5-F7: direct browser HTTP; final admin captures: transparent Node HTTP bridge forwarding actual Vite/API responses" : "direct browser HTTP",
  previousIncompleteRuns: [...(previous?.previousIncompleteRuns || []), ...(!reuse && previous?.status === "failed" ? [{ runId: previous.runId, fixtures: previous.fixtures }] : [])] };
const contexts = [];
let browser;

async function save() {
  record.checks = [...new Map(record.checks.map((check) => [check.name, check])).values()];
  await fs.writeFile(path.join(screenshotDir, "qa-results.json"), JSON.stringify(record, null, 2) + "\n");
}
function checked(name, details = {}) {
  if (!record.checks.some((check) => check.name === name)) record.checks.push({ name, passed: true, ...details });
  console.log(`PASS ${name}`);
}
async function call(method, endpoint, token, body) {
  const response = await fetch(`${apiUrl}${endpoint}`, { method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  assert.ok(response.ok, `${method} ${endpoint}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}
const login = (email) => call("POST", "/auth/login", null, { email, password });
async function newPage(token) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  contexts.push(context);
  if (process.env.QA_HTTP_BRIDGE === "1") await context.route("**/*", async (route) => {
    const request = route.request();
    if (!["localhost", "127.0.0.1"].includes(new URL(request.url()).hostname)) return route.continue();
    try {
      const response = await fetch(request.url(), { method: request.method(), headers: request.headers(),
        body: request.postDataBuffer() || undefined, redirect: "manual", signal: AbortSignal.timeout(15_000) });
      const headers = Object.fromEntries(response.headers);
      for (const header of ["content-encoding", "content-length", "transfer-encoding"]) delete headers[header];
      await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
    } catch { await route.abort(); }
  });
  if (token) await context.addInitScript((value) => localStorage.setItem("bkmart_token", value), token);
  const page = await context.newPage();
  page.on("pageerror", (error) => record.browserErrors.push(error.message));
  return page;
}
async function settled(page) {
  await page.locator(".spinner").first().waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
}
async function capture(page, filename, caption, { fullPage = true, masks = [] } = {}) {
  await settled(page);
  // Mask pre-existing demo recovery-command passwords in the admin UI, if shown.
  const commands = page.locator("code").filter({ hasText: /system\/|BkSys#|bkmart123/ });
  await page.screenshot({ path: path.join(screenshotDir, filename), fullPage, animations: "disabled", mask: [commands, ...masks], maskColor: "#e1e5eb" });
  const metadata = { file: filename, caption, route: page.url().startsWith("http") ? new URL(page.url()).pathname + new URL(page.url()).search : page.url(),
    viewport: page.viewportSize(), fullPage, capturedAt: new Date().toISOString() };
  const existingIndex = record.screenshots.findIndex((entry) => entry.file === filename);
  if (existingIndex >= 0) record.screenshots[existingIndex] = metadata;
  else record.screenshots.push(metadata);
  await save();
}
async function goto(page, route, heading) {
  // Chromium occasionally fails its first loopback navigation on this Windows host.
  for (let attempt = 0; ; attempt++) {
    try { await page.goto(`${uiUrl}${route}`, { waitUntil: "domcontentloaded" }); break; }
    catch (error) { if (attempt >= 2 || !/ERR_NETWORK_ACCESS_DENIED/.test(error.message)) throw error; }
  }
  if (heading) await page.getByRole("heading", { name: heading, exact: true }).waitFor();
  await settled(page);
}
async function loginUi(page, email, expectedPath) {
  await goto(page, "/login", "Đăng nhập");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL(`${uiUrl}${expectedPath}`);
  await settled(page);
}
async function mobileCapture(page, file, caption) {
  await page.setViewportSize({ width: 390, height: 844 });
  const sizes = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  assert.ok(sizes.content <= sizes.viewport, `mobile horizontal overflow: ${JSON.stringify(sizes)}`);
  checked(`390px layout has no horizontal overflow: ${caption}`);
  await capture(page, file, caption);
  await page.setViewportSize({ width: 1440, height: 1000 });
}

try {
  browser = await chromium.launch({ executablePath: process.env.QA_BROWSER_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  record.browserVersion = browser.version();
  const [seller1, seller2, admin, tree, sample] = await Promise.all([
    login("seller1@bkmart.vn"), login("seller2@bkmart.vn"), login("admin@bkmart.vn"), call("GET", "/categories"), call("GET", "/products?pageSize=2"),
  ]);
  const leaves = (nodes) => nodes.flatMap((node) => node.children?.length ? leaves(node.children) : [node]);
  const categoryId = leaves(tree)[0].id;
  const buyerEmail = `ui-qa-${runId}@example.test`;
  const buyer = reuse ? await login(buyerEmail) : await call("POST", "/auth/register", null, { email: buyerEmail, password, fullName: "Khách kiểm tra giao diện", phone: "0901234567" });
  record.fixtures.buyerId = buyer.user.id;
  const productBodies = ["Tai nghe BK Audio · QA", "Bình giữ nhiệt BK Green · QA"].map((name, index) => ({
    name: `${name} ${runId}`, categoryId, price: index ? 180_000 : 320_000, stock: 5,
    thumbnailUrl: sample.items[index]?.thumbnailUrl || "https://picsum.photos/seed/bkmart-ui-qa/600/600",
    description: "Sản phẩm chỉ dùng để kiểm tra giao diện giỏ hàng, thanh toán và đơn hàng trong database QA riêng.",
    attributes: { purpose: "UI QA" }, images: [], variants: [], tags: ["ui-qa"],
  }));
  const products = [];
  for (const [index, seller] of [seller1, seller2].entries()) products.push(reuse
    ? await call("GET", `/products/${previous.fixtures.products[index].productId}`)
    : await call("POST", "/seller/products", seller.token, productBodies[index]));
  for (const product of products) product.shopId ??= product.shop?.id;
  record.fixtures.products = products.map((product, index) => ({ productId: product.productId, shopId: product.shopId, initialStock: 5, quantity: index ? 1 : 2 }));
  await save();

  if (!adminOnly) {
  const publicPage = await newPage();
  await goto(publicPage, "/");
  await publicPage.locator(".product-card").first().waitFor();
  await capture(publicPage, "01-home.png", "Trang chủ với danh mục và sản phẩm thật từ database QA.", { fullPage: false });
  await goto(publicPage, "/search?sort=priceAsc&inStock=1");
  await publicPage.locator(".product-card").first().waitFor();
  await capture(publicPage, "02-search.png", "Tìm kiếm: lọc còn hàng và sắp xếp giá tăng dần.", { fullPage: false });

  const buyerPage = await newPage();
  await loginUi(buyerPage, buyerEmail, "/");
  checked("buyer login through the UI");
  let checkout;
  if (!continueOrders) {
  await goto(buyerPage, `/products/${products[0].productId}`);
  await buyerPage.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }).waitFor();
  const add = buyerPage.waitForResponse((response) => response.url().endsWith("/api/cart/items") && response.request().method() === "POST");
  await buyerPage.getByRole("button", { name: "Thêm vào giỏ hàng", exact: true }).click();
  assert.equal((await add).status(), 201);
  await call("PATCH", `/cart/items/${products[0].productId}`, buyer.token, { quantity: 2 });
  await call("POST", "/cart/items", buyer.token, { productId: products[1].productId, quantity: 1 });
  checked("product detail adds to Mongo cart through UI");
  await goto(buyerPage, "/cart", "Giỏ hàng");
  await buyerPage.locator(".cart-shop").nth(1).waitFor();
  assert.equal(await buyerPage.locator(".cart-shop").count(), 2);
  assert.equal((await buyerPage.locator(".cart-count").innerText()).trim(), "3");
  checked("two-shop cart and header badge show three units");
  await capture(buyerPage, "04-cart-two-shops.png", "F5: hai nhóm shop, chọn món, tồn kho và badge 3 món.");
  await mobileCapture(buyerPage, "18-mobile-cart.png", "F5: giỏ hàng ở màn hình 390px.");
  await buyerPage.getByRole("button", { name: "Mua hàng", exact: true }).click();
  await buyerPage.waitForURL(`${uiUrl}/checkout`);
  await buyerPage.getByLabel("Họ tên người nhận", { exact: true }).fill("Nguyễn Minh Anh (QA)");
  await buyerPage.getByLabel("Số điện thoại", { exact: true }).fill("0901234567");
  await buyerPage.getByLabel("Địa chỉ nhận hàng", { exact: true }).fill("268 Lý Thường Kiệt, Thành phố Hồ Chí Minh");
  await buyerPage.getByLabel("Ghi chú", { exact: true }).fill("Đơn kiểm tra giao diện trên database QA riêng.");
  await settled(buyerPage);
  await capture(buyerPage, "05-checkout-two-shops.png", "F6: thông tin nhận hàng, voucher từng shop, COD và dự kiến hai đơn.");
  await mobileCapture(buyerPage, "19-mobile-checkout.png", "F6: trang thanh toán ở màn hình 390px.");

  // Inject a real stock change after the checkout page loaded. This is not a mocked API response.
  await call("PUT", `/seller/products/${products[1].productId}`, seller2.token, { ...productBodies[1], stock: 0 });
  const failedResponse = buyerPage.waitForResponse((response) => response.url().endsWith("/api/orders/checkout") && response.request().method() === "POST");
  await buyerPage.getByRole("button", { name: "Đặt hàng", exact: true }).click();
  assert.equal((await failedResponse).status(), 409);
  await buyerPage.getByRole("alert").filter({ hasText: "Không đủ tồn kho" }).waitFor();
  assert.equal((await call("GET", "/orders", buyer.token)).total, 0);
  const unchanged = await call("GET", `/products/${products[0].productId}`);
  assert.equal(unchanged.stock, 5);
  checked("real stock-shortage checkout shows 409; no buyer orders and first shop stock unchanged");
  await capture(buyerPage, "20-checkout-stock-error.png", "F6: lỗi tồn kho thật ở shop thứ hai; không có đơn nào được tạo.");
  await call("PUT", `/seller/products/${products[1].productId}`, seller2.token, productBodies[1]);

  const successResponse = buyerPage.waitForResponse((response) => response.url().endsWith("/api/orders/checkout") && response.request().method() === "POST");
  await buyerPage.getByRole("button", { name: "Đặt hàng", exact: true }).click();
  const response = await successResponse;
  assert.equal(response.status(), 201);
  checkout = await response.json();
  assert.equal(checkout.orders.length, 2);
  record.fixtures.checkoutId = checkout.checkoutId;
  record.fixtures.orderIds = checkout.orders.map((order) => order.orderId);
  await buyerPage.waitForURL(`${uiUrl}/orders`);
  await buyerPage.locator("article.order-card").nth(1).waitFor();
  assert.equal((await call("GET", "/cart", buyer.token)).summary.itemCount, 0);
  checked("UI checkout creates two orders, navigates to buyer orders and clears purchased cart");
  await capture(buyerPage, "06-buyer-orders-success.png", "F6/F7: hai đơn PENDING xuất hiện sau khi thanh toán thành công.");
  } else {
    checkout = { checkoutId: previous.fixtures.checkoutId, orders: await Promise.all(previous.fixtures.orderIds.map((id) => call("GET", `/orders/${id}`, buyer.token))) };
    await goto(buyerPage, "/orders", "Đơn mua");
    await buyerPage.locator("article.order-card").nth(1).waitFor();
  }

  const firstOrder = checkout.orders.find((order) => order.shopId === products[0].shopId);
  const secondOrder = checkout.orders.find((order) => order.shopId === products[1].shopId);
  const firstCard = buyerPage.getByRole("article", { name: `Đơn hàng ${firstOrder.orderId}`, exact: true });
  await firstCard.getByRole("button", { name: "Chi tiết", exact: true }).click();
  await buyerPage.getByRole("dialog").getByText("Nguyễn Minh Anh (QA) · 0901234567").waitFor();
  await capture(buyerPage, "07-order-detail.png", "F7: chi tiết đơn, snapshot giá, địa chỉ nhận và trạng thái thanh toán.", { fullPage: false });
  await buyerPage.getByRole("button", { name: "Đóng", exact: true }).click();
  const secondCard = buyerPage.getByRole("article", { name: `Đơn hàng ${secondOrder.orderId}`, exact: true });
  if (secondOrder.status === "PENDING") {
  await secondCard.getByRole("button", { name: "Hủy đơn", exact: true }).click();
  await buyerPage.getByRole("dialog", { name: "Hủy đơn hàng?", exact: true }).waitFor();
  await capture(buyerPage, "08-cancel-confirmation.png", "F7: xác nhận trước khi hủy đơn PENDING.", { fullPage: false });
  await buyerPage.getByRole("dialog").getByRole("button", { name: "Hủy đơn", exact: true }).click();
  await secondCard.getByText("Đã hủy", { exact: true }).waitFor();
  assert.equal((await call("GET", `/products/${products[1].productId}`)).stock, 5);
  checked("buyer cancellation through UI restores second shop stock");
  await capture(buyerPage, "09-buyer-orders-cancelled.png", "F7: hủy đơn shop thứ hai; đơn shop thứ nhất được xử lý độc lập.");
  }

  const sellerPage = await newPage();
  await loginUi(sellerPage, "seller1@bkmart.vn", "/seller");
  await goto(sellerPage, "/seller/orders", "Đơn hàng của shop");
  const sellerCard = sellerPage.getByRole("article", { name: `Đơn hàng ${firstOrder.orderId}`, exact: true });
  await sellerCard.waitFor();
  if (firstOrder.status === "PENDING") await capture(sellerPage, "10-seller-orders-pending.png", "F7 seller: đơn mới thuộc shop hiện trong danh sách và có nút xác nhận.");
  let currentStatus = (await call("GET", `/orders/${firstOrder.orderId}`, buyer.token)).status;
  for (const [previousStatus, label, nextStatus, statusText] of [["PENDING", "Xác nhận đơn", "CONFIRMED", "Đã xác nhận"], ["CONFIRMED", "Bắt đầu giao hàng", "SHIPPING", "Đang giao"], ["SHIPPING", "Xác nhận đã giao", "DELIVERED", "Đã giao"]]) {
    if (currentStatus !== previousStatus) continue;
    await sellerCard.getByRole("button", { name: label, exact: true }).click();
    await sellerPage.getByRole("dialog").getByRole("button", { name: label, exact: true }).click();
    await sellerCard.getByText(statusText, { exact: true }).waitFor();
    currentStatus = nextStatus;
  }
  const delivered = await call("GET", `/orders/${firstOrder.orderId}`, buyer.token);
  assert.equal(delivered.status, "DELIVERED");
  assert.equal(delivered.paymentStatus, "PAID");
  checked("seller UI follows CONFIRMED → SHIPPING → DELIVERED and COD becomes PAID");
  await capture(sellerPage, "11-seller-orders-delivered.png", "F7 seller: đơn DELIVERED và COD đã thanh toán sau ba bước hợp lệ.");
  await goto(buyerPage, "/orders", "Đơn mua");
  const filteredOrders = buyerPage.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/orders" && url.searchParams.get("status") === "CANCELLED";
  });
  await buyerPage.getByRole("button", { name: "Đã hủy", exact: true }).click();
  assert.equal((await filteredOrders).status(), 200);
  await buyerPage.waitForFunction(() => document.querySelectorAll("article.order-card").length === 1);
  assert.equal(await buyerPage.locator("article.order-card").count(), 1);
  checked("buyer status filter returns only cancelled order");
  await buyerPage.getByRole("button", { name: "Tất cả", exact: true }).click();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  await buyerPage.getByLabel("Từ ngày", { exact: true }).fill(day);
  await buyerPage.getByLabel("Đến ngày", { exact: true }).fill(day);
  const datedOrders = buyerPage.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/orders" && url.searchParams.get("from") === day && url.searchParams.get("to") === day;
  });
  await buyerPage.getByRole("button", { name: "Lọc ngày", exact: true }).click();
  assert.equal((await datedOrders).status(), 200);
  await buyerPage.waitForFunction(() => document.querySelectorAll("article.order-card").length === 2);
  assert.equal(await buyerPage.locator("article.order-card").count(), 2);
  checked("inclusive same-day buyer order filters keep both orders");
  await buyerPage.getByRole("link", { name: "Đánh giá sản phẩm", exact: true }).click();
  await buyerPage.getByText(`Viết đánh giá của bạn (Đơn hàng #${firstOrder.orderId} đã giao)`, { exact: true }).waitFor();
  await capture(buyerPage, "03-product-details.png", "F4/F7: trang sản phẩm thật và form đánh giá dành cho người mua có đơn DELIVERED.");

  await goto(sellerPage, "/seller/products", "Sản phẩm của tôi");
  await sellerPage.locator("table.table tbody tr").first().waitFor();
  await capture(sellerPage, "12-seller-products.png", "F1: danh sách sản phẩm của người bán, tồn kho và trạng thái.", { fullPage: false });
  await goto(sellerPage, `/seller/products/${products[0].productId}/edit`);
  await sellerPage.getByLabel("Tên sản phẩm *", { exact: true }).waitFor();
  await capture(sellerPage, "13-seller-product-form.png", "F1: chỉnh sửa sản phẩm Oracle và thuộc tính linh hoạt MongoDB, không ghi thay đổi.");
  await goto(buyerPage, "/account", "Tài khoản của tôi");
  await buyerPage.getByText("Khách kiểm tra giao diện", { exact: true }).last().waitFor();
  await capture(buyerPage, "17-account.png", "F0: thông tin tài khoản QA đã đăng nhập; không có token hay mật khẩu.", { fullPage: false });
  }

  const adminPage = await newPage();
  await loginUi(adminPage, "admin@bkmart.vn", "/admin");
  await goto(adminPage, "/admin/categories");
  await adminPage.getByRole("heading", { name: /danh mục/i }).first().waitFor();
  await capture(adminPage, "14-admin-categories.png", "F2 admin: cây danh mục, xem dữ liệu; không thay đổi danh mục.", { fullPage: false });
  await goto(adminPage, "/admin/shops");
  await adminPage.locator("table.table tbody tr").first().waitFor();
  await capture(adminPage, "15-admin-shops.png", "F2 admin: danh sách shop, trạng thái và thống kê; không khóa shop.", { fullPage: false });
  await goto(adminPage, "/admin/backups");
  await adminPage.getByRole("heading", { name: /sao lưu|lưu trữ/i }).first().waitFor();
  await capture(adminPage, "16-admin-storage.png", "Admin: trang lưu trữ và lịch sử sao lưu chỉ đọc. Không chạy backup/restore; ẩn mật khẩu trong lệnh mẫu nếu hiển thị.");
  const sources = ["topics/03-transaction/results/oracle-01_checkout_atomicity.txt", "topics/03-transaction/results/mongo-01_with_transaction.txt"];
  const escaped = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const logs = await Promise.all(sources.map(async (source) => ({ source, text: await fs.readFile(path.join(root, source), "utf8") })));
  const logHtml = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Topic 03 · Actual atomicity logs</title><style>body{margin:0;background:#f3f5f8;color:#1d232b;font:16px/1.5 'Segoe UI',sans-serif}main{max-width:1250px;margin:36px auto;padding:0 24px}h1{color:#0b5cc7}section{background:white;border:1px solid #e1e5eb;border-radius:8px;padding:20px;margin-top:20px}h2{font-size:17px;margin:0 0 16px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.7 Consolas,monospace;margin:0}small{color:#67717e}</style><main><h1>Topic 03 · Atomicity</h1><p>Trình xem log thực tế, xuất HTML từ artifact đã chạy; đây không phải ảnh terminal.</p><small>Nội dung dưới đây được đọc nguyên văn từ các file kết quả. Thời điểm xuất: ${escaped(new Date().toISOString())}.</small>${logs.map(({ source, text }) => `<section><h2>${escaped(source)}</h2><pre>${escaped(text)}</pre></section>`).join("")}</main></html>`;
  await fs.writeFile(path.join(screenshotDir, "21-topic03-atomicity.html"), logHtml, "utf8");
  const logPage = await newPage();
  await logPage.setContent(logHtml);
  await capture(logPage, "21-topic03-atomicity.png", "Topic 03: trình xem HTML hiển thị nguyên văn log Oracle/Mongo trước/sau, không phải ảnh terminal.");
  checked("representative public, buyer, seller and admin pages rendered without browser JS errors");
  assert.deepEqual(record.browserErrors, []);
  record.fixtures.finalOrders = (await call("GET", "/orders", buyer.token)).items.map(({ orderId, shopId, status, paymentStatus }) => ({ orderId, shopId, status, paymentStatus }));
  record.fixtures.finalProducts = await Promise.all(products.map(async (product) => {
    const current = await call("GET", `/products/${product.productId}`);
    return { productId: current.productId, stock: current.stock, soldCount: current.soldCount };
  }));
  record.status = "passed";
} catch (error) {
  record.status = "failed";
  record.error = error.message;
  throw error;
} finally {
  record.finishedAt = new Date().toISOString();
  await save();
  for (const context of contexts) await context.close().catch(() => {});
  await browser?.close();
}
