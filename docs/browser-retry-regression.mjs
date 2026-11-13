// Controlled UI regressions: real local app/auth/cart/voucher APIs, injected
// voucher/auth/late-response failures. EVERY checkout POST is intercepted before
// network; this script cannot create orders. No screenshots claim these mocks as real orders.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiUrl = process.env.QA_API_URL || "http://localhost:4001/api";
const uiUrl = process.env.QA_UI_URL || "http://localhost:5174";
for (const address of [apiUrl, uiUrl]) assert.ok(["localhost", "127.0.0.1"].includes(new URL(address).hostname));
assert.ok(process.env.PLAYWRIGHT_CORE_PATH, "Set PLAYWRIGHT_CORE_PATH to temporary playwright-core/index.mjs");
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_CORE_PATH).href);
const evidence = JSON.parse(await fs.readFile(path.join(root, "docs/report/screenshots/qa-results.json"), "utf8"));
const productId = evidence.fixtures.products[1].productId;
const buyerId = evidence.fixtures.buyerId;
const email = `ui-qa-${evidence.runId}@example.test`;
const password = process.env.QA_DEMO_PASSWORD || "123456";
const result = { startedAt: new Date().toISOString(), buyerId, productId, apiUrl, uiUrl,
  scope: "Controlled failure/lifecycle UI tests. All checkout POST responses injected; no orders created.",
  transport: "Transparent Node HTTP bridge for actual local app/API requests; explicitly injected endpoints listed in checks.",
  checks: [], checkoutPostsIntercepted: 0, unexpectedCheckoutPostsBlocked: 0, checkoutPostsForwarded: 0, status: "running" };
let buyer;
let browser;
let cartFixtureAdded = false;
const contexts = [];

async function api(method, endpoint, body) {
  assert.notEqual(`${method} ${endpoint}`, "POST /orders/checkout", "Node API helper must never create orders");
  const response = await fetch(`${apiUrl}${endpoint}`, { method,
    headers: { ...(buyer?.token ? { Authorization: `Bearer ${buyer.token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
  const data = await response.json().catch(() => null);
  assert.ok(response.ok, `${method} ${endpoint}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}
function passed(name, details = {}) { result.checks.push({ name, passed: true, ...details }); console.log(`PASS ${name}`); }
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh" });
  contexts.push(context);
  await context.addInitScript((token) => localStorage.setItem("bkmart_token", token), buyer.token);
  // Real HTTP bridge avoids this host's intermittent Chromium loopback denial.
  // Independent defense: no checkout request can reach Vite/backend even if a test route misses it.
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
    if (request.method() === "POST" && url.pathname.replace(/\/+$/, "") === "/api/orders/checkout") {
      result.unexpectedCheckoutPostsBlocked++;
      return route.abort();
    }
    try {
      const response = await fetch(request.url(), { method: request.method(), headers: request.headers(),
        body: request.postDataBuffer() || undefined, redirect: "manual", signal: AbortSignal.timeout(15_000) });
      const headers = Object.fromEntries(response.headers);
      for (const header of ["content-encoding", "content-length", "transfer-encoding"]) delete headers[header];
      await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
    } catch (error) {
      if (!/closed/i.test(error.message)) {
        result.httpBridgeFailures ??= [];
        result.httpBridgeFailures.push({ path: url.pathname, message: error.message });
      }
      await route.abort().catch(() => {});
    }
  });
  return context.newPage();
}
async function checkoutForm(page) {
  for (let attempt = 0; ; attempt++) {
    try { await page.goto(`${uiUrl}/checkout`, { waitUntil: "domcontentloaded" }); break; }
    catch (error) { if (attempt >= 2 || !/ERR_FAILED|ERR_NETWORK_ACCESS_DENIED/.test(error.message)) throw error; }
  }
  await page.getByRole("heading", { name: "Thanh toán", exact: true }).waitFor();
  await page.getByLabel("Họ tên người nhận", { exact: true }).fill("Người kiểm tra retry QA");
  await page.getByLabel("Số điện thoại", { exact: true }).fill("0901234567");
  await page.getByLabel("Địa chỉ nhận hàng", { exact: true }).fill("268 Lý Thường Kiệt, TP Hồ Chí Minh");
}
const isCheckout = (response) => new URL(response.url()).pathname === "/api/orders/checkout" && response.request().method() === "POST";

try {
  const loginResponse = await fetch(`${apiUrl}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(loginResponse.status, 200);
  buyer = await loginResponse.json();
  assert.equal(buyer.user.id, buyerId);
  const cartBefore = await api("GET", "/cart");
  assert.ok(!cartBefore.shops.flatMap((shop) => shop.items).some((item) => item.productId === productId), "QA regression must not overwrite a pre-existing cart row");
  const orderCountBefore = (await api("GET", "/orders")).total;
  await api("POST", "/cart/items", { productId, quantity: 1 });
  cartFixtureAdded = true;
  browser = await chromium.launch({ executablePath: process.env.QA_BROWSER_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  result.browserVersion = browser.version();

  // Regression 1: a retry button inside a valid checkout form must not submit it.
  const voucherPage = await newPage();
  let releaseVouchers = false;
  let voucherFailureCount = 0;
  let accidentalCheckout = 0;
  await voucherPage.route("**/api/vouchers/available?*", async (route) => {
    if (releaseVouchers) return route.fallback();
    voucherFailureCount++;
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "QA_VOUCHER_OUTAGE", message: "Lỗi voucher có kiểm soát để kiểm tra nút thử lại" } }) });
  });
  await voucherPage.route("**/api/orders/checkout", async (route) => {
    accidentalCheckout++; result.checkoutPostsIntercepted++;
    await route.abort();
  });
  await checkoutForm(voucherPage);
  const retry = voucherPage.locator(".checkout-voucher").getByRole("button", { name: "Thử lại", exact: true });
  await retry.waitFor();
  assert.equal(await voucherPage.locator("form.checkout-grid").evaluate((form) => form.checkValidity()), true);
  const voucherRecovered = voucherPage.waitForResponse((response) => new URL(response.url()).pathname === "/api/vouchers/available" && response.status() === 200);
  releaseVouchers = true;
  await retry.click();
  await voucherRecovered;
  await retry.waitFor({ state: "hidden" });
  assert.equal(accidentalCheckout, 0, "clicking voucher retry must not submit checkout");
  passed("voucher503 → retryreal200 in valid checkout form sends zero checkout POST", { injectedVoucherFailures: voucherFailureCount, attemptedCheckoutPosts: accidentalCheckout });
  await voucherPage.context().close();

  // Regression 2: an expired auth response must not delete the original requestId/body.
  const authPage = await newPage();
  const capturedAuthBodies = [];
  await authPage.route("**/api/orders/checkout", async (route) => {
    capturedAuthBodies.push(route.request().postDataJSON());
    result.checkoutPostsIntercepted++;
    const first = capturedAuthBodies.length === 1;
    await route.fulfill({ status: first ? 401 : 503, contentType: "application/json", body: JSON.stringify({ error: {
      code: first ? "UNAUTHORIZED" : "QA_AMBIGUOUS_FAILURE", message: first ? "Phiên xác thực hết hạn (test)" : "Lỗi phản hồi có kiểm soát (test)",
    } }) });
  });
  await checkoutForm(authPage);
  const authFailure = authPage.waitForResponse(isCheckout);
  await authPage.getByRole("button", { name: "Đặt hàng", exact: true }).click();
  assert.equal((await authFailure).status(), 401);
  await authPage.waitForURL(`${uiUrl}/login`);
  const key = `bkmart:checkout:${buyerId}`;
  const saved = await authPage.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), key);
  assert.deepEqual(saved, capturedAuthBodies[0]);
  passed("401 auth failure preserves the original requestId and exact body through logout");
  await authPage.getByLabel("Email", { exact: true }).fill(email);
  await authPage.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await authPage.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await authPage.waitForURL(`${uiUrl}/checkout`);
  const replayResponse = authPage.waitForResponse(isCheckout);
  await authPage.getByRole("button", { name: "Kiểm tra yêu cầu đặt hàng", exact: true }).click();
  assert.equal((await replayResponse).status(), 503);
  assert.deepEqual(capturedAuthBodies[1], capturedAuthBodies[0]);
  assert.deepEqual(await authPage.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), key), saved);
  passed("relogin replays the exact stored key/body; controlled503 keeps recovery data");
  await authPage.context().close();

  // Regression 3: resolving a successful request after leaving must clear storage
  // but must not navigate away from the buyer's new page. This response is injected.
  const latePage = await newPage();
  let releaseResponse;
  let lateBody;
  let signalStarted;
  const started = new Promise((resolve) => { signalStarted = resolve; });
  await latePage.route("**/api/orders/checkout", async (route) => {
    lateBody = route.request().postDataJSON();
    result.checkoutPostsIntercepted++;
    signalStarted();
    await new Promise((resolve) => { releaseResponse = resolve; });
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ checkoutId: lateBody.requestId,
      orders: [{ orderId: -1 }], cartCleanupPending: false }) });
  });
  await checkoutForm(latePage);
  const lateResponse = latePage.waitForResponse(isCheckout);
  await latePage.getByRole("button", { name: "Đặt hàng", exact: true }).click();
  await started;
  await latePage.getByRole("link", { name: "Về giỏ hàng", exact: true }).click();
  await latePage.waitForURL(`${uiUrl}/cart`);
  releaseResponse();
  assert.equal((await lateResponse).status(), 201);
  await latePage.waitForFunction((key) => sessionStorage.getItem(key) === null, key);
  await latePage.waitForTimeout(100);
  assert.equal(new URL(latePage.url()).pathname, "/cart");
  await latePage.getByRole("heading", { name: "Giỏ hàng", exact: true }).waitFor();
  passed("late injected success clears original storage after unmount without redirecting from cart");
  await latePage.context().close();

  // Regression 4: an older component completing must not erase a newer request
  // saved under the same user's storage key. Newer saved state is injected here.
  const newerPage = await newPage();
  let releaseOlderResponse;
  let signalOlderStarted;
  let olderBody;
  const olderStarted = new Promise((resolve) => { signalOlderStarted = resolve; });
  await newerPage.route("**/api/orders/checkout", async (route) => {
    olderBody = route.request().postDataJSON();
    result.checkoutPostsIntercepted++;
    signalOlderStarted();
    await new Promise((resolve) => { releaseOlderResponse = resolve; });
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ checkoutId: olderBody.requestId,
      orders: [{ orderId: -2 }], cartCleanupPending: false }) });
  });
  await checkoutForm(newerPage);
  const olderResponse = newerPage.waitForResponse(isCheckout);
  await newerPage.getByRole("button", { name: "Đặt hàng", exact: true }).click();
  await olderStarted;
  await newerPage.getByRole("link", { name: "Về giỏ hàng", exact: true }).click();
  await newerPage.waitForURL(`${uiUrl}/cart`);
  const newerSavedBody = { ...olderBody, requestId: crypto.randomUUID(), note: "Newer controlled recovery state" };
  await newerPage.evaluate(({ key, body }) => sessionStorage.setItem(key, JSON.stringify(body)), { key, body: newerSavedBody });
  releaseOlderResponse();
  assert.equal((await olderResponse).status(), 201);
  await newerPage.waitForTimeout(100);
  assert.deepEqual(await newerPage.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), key), newerSavedBody);
  assert.equal(new URL(newerPage.url()).pathname, "/cart");
  passed("older unmounted completion cannot erase a newer persisted requestId/body");

  assert.equal(result.unexpectedCheckoutPostsBlocked, 0);
  assert.equal(result.checkoutPostsForwarded, 0);
  assert.equal((await api("GET", "/orders")).total, orderCountBefore);
  passed("all checkout POSTs intercepted before network; actual buyer order count unchanged", { orderCountBefore });
  result.status = "passed";
} catch (error) {
  result.status = "failed";
  result.error = error.message;
  throw error;
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser?.close();
  if (cartFixtureAdded) {
    try { await api("DELETE", `/cart/items/${productId}`); result.cartFixtureRemoved = true; }
    catch (error) { result.cleanupError = error.message; result.status = "failed"; process.exitCode = 1; }
  }
  result.finishedAt = new Date().toISOString();
  await fs.writeFile(path.join(root, "docs/browser-retry-regression-results.json"), JSON.stringify(result, null, 2) + "\n");
}
