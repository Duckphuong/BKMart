// Service orchestration tests, without database connections.
// The in-memory transaction below deliberately models rollback; it does not prove
// real Oracle locking/durability or Mongo write concern. Those need the smoke/lab runs.
// Run: node --experimental-test-module-mocks --test backend/test/orders.test.js
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { checkoutBody, orderFilters, statusBody } from "../src/modules/orders/orders.schema.js";

const buyerId = 7;
const sellerId = 42;
const connection = Object.freeze({ fake: "one transaction connection" });
let state;
const copy = (value) => structuredClone(value);
const product = (id) => state.sql.products.find((row) => row.productId === id);
const order = (id) => state.sql.orders.find((row) => row.orderId === id);
const request = (id) => state.sql.requests.find((row) => row.checkoutId === id);
const voucher = (id) => state.sql.vouchers.find((row) => row.voucherId === id);

function transactionConnection(conn) {
  assert.equal(conn, connection, "all transaction repository operations share the supplied connection");
  assert.equal(state.inTransaction, true);
}

async function withTransaction(fn) {
  assert.equal(state.inTransaction, false);
  const snapshot = copy(state.sql);
  state.inTransaction = true;
  state.events.push("begin");
  try {
    const result = await fn(connection);
    state.events.push("commit");
    return result;
  } catch (err) {
    state.sql = snapshot;
    state.events.push("rollback");
    throw err;
  } finally {
    state.inTransaction = false;
  }
}

function matches(item, filter) {
  return Object.entries(filter).every(([key, wanted]) => {
    if (wanted && typeof wanted === "object" && "$exists" in wanted) return Object.hasOwn(item, key) === wanted.$exists;
    if (wanted instanceof Date) return new Date(item[key]).getTime() === wanted.getTime();
    return item[key] === wanted;
  });
}

const cartCollection = {
  async findOne(filter) { assert.equal(filter.userId, buyerId); return copy(state.cart); },
  async updateOne(filter, update, options) {
    state.events.push("mongo:cleanup");
    state.cleanupCalls.push(copy({ filter, update, options }));
    if (state.failMongoCleanup) throw new Error("injected Mongo outage");
    state.beforeCleanup?.();
    state.cart.items = state.cart.items.filter((item) => !update.$pull.items.$or.some((filter) => matches(item, filter)));
    return { acknowledged: true, modifiedCount: 1 };
  },
};

function detail(id, requestedBuyer = null, requestedShop = null) {
  const found = order(id);
  if (!found || (requestedBuyer != null && found.buyerId !== requestedBuyer) || (requestedShop != null && found.shopId !== requestedShop)) return null;
  const payment = state.sql.payments.find((row) => row.orderId === id);
  return copy({ ...found, shopName: state.sql.shops.find((row) => row.shopId === found.shopId).name,
    items: state.sql.items.filter((row) => row.orderId === id),
    paymentMethod: payment?.method, paymentStatus: payment?.status,
  });
}

const repository = {
  async lockBuyer(conn, id) { transactionConnection(conn); return id === buyerId ? { userId: id } : null; },
  async findCheckout(conn, id, key) { transactionConnection(conn); return copy(request(key) || null); },
  async pendingCleanups(id, conn = null) {
    if (state.inTransaction) transactionConnection(conn);
    return copy(state.sql.requests.filter((row) => row.buyerId === id && row.cleanupDone === 0 && row.responseJson));
  },
  async markCleaned(id, key, conn = null) {
    if (state.inTransaction) transactionConnection(conn);
    state.events.push("outbox:cleaned"); request(key).cleanupDone = 1;
  },
  async insertCheckout(conn, id, key, hash, items) {
    transactionConnection(conn);
    state.sql.requests.push({ buyerId: id, checkoutId: key, requestHash: hash, itemsJson: JSON.stringify(items), responseJson: null, cleanupDone: 0 });
  },
  async finishCheckout(conn, id, key, response) { transactionConnection(conn); request(key).responseJson = JSON.stringify(response); },
  async lockProduct(conn, id) { transactionConnection(conn); return copy(product(id) || null); },
  async findShop(conn, id) { transactionConnection(conn); return copy(state.sql.shops.find((row) => row.shopId === id) || null); },
  async sellerShop(id) { return copy(state.sql.shops.find((row) => row.ownerId === id) || null); },
  async reserveStock(conn, id, quantity) {
    transactionConnection(conn);
    state.events.push(`reserve:${id}`);
    const row = product(id);
    if (row.stock < quantity) return { rowsAffected: 0 };
    row.stock -= quantity; row.soldCount += quantity;
    return { rowsAffected: 1 };
  },
  async lockVoucher(conn, code) { transactionConnection(conn); return copy(state.sql.vouchers.find((row) => row.code === code) || null); },
  async useVoucher(conn, id) {
    transactionConnection(conn);
    const row = voucher(id);
    if (row.usedCount >= row.quantity) return { rowsAffected: 0 };
    row.usedCount++;
    return { rowsAffected: 1 };
  },
  async insertOrder(conn, values) {
    transactionConnection(conn);
    const id = state.nextOrderId++;
    state.sql.orders.push({ ...values, orderId: id, status: "PENDING", shippingFee: 0 });
    return id;
  },
  async insertItem(conn, id, item) {
    transactionConnection(conn);
    state.sql.items.push({ orderId: id, productId: item.productId, productName: item.name, quantity: item.quantity, unitPrice: item.price, flashSaleId: null });
  },
  async insertPayment(conn, id, method, amount) {
    transactionConnection(conn);
    if (order(id).shopId === state.failPaymentShop) throw new Error("injected payment insert failure");
    state.sql.payments.push({ orderId: id, method, amount, status: "PENDING" });
  },
  async orderDetail(conn, id, requestedBuyer, requestedShop) { if (conn) transactionConnection(conn); return detail(id, requestedBuyer, requestedShop); },
  async lockOrder(conn, id, requestedBuyer, requestedShop) { transactionConnection(conn); return detail(id, requestedBuyer, requestedShop); },
  async orderItems(conn, id) { transactionConnection(conn); return copy(state.sql.items.filter((row) => row.orderId === id)); },
  async restoreStock(conn, id, quantity) {
    transactionConnection(conn);
    const row = product(id);
    if (row.soldCount < quantity) return { rowsAffected: 0 };
    row.stock += quantity; row.soldCount -= quantity;
    return { rowsAffected: 1 };
  },
  async restoreVoucher(conn, id) {
    transactionConnection(conn);
    const row = voucher(id);
    if (row.usedCount < 1) return { rowsAffected: 0 };
    row.usedCount--;
    return { rowsAffected: 1 };
  },
  async setStatus(conn, id, status) { transactionConnection(conn); order(id).status = status; },
  async cancelPayment(conn, id) {
    transactionConnection(conn);
    const row = state.sql.payments.find((row) => row.orderId === id);
    row.status = row.status === "PAID" ? "REFUNDED" : "FAILED";
  },
  async collectCod(conn, id) {
    transactionConnection(conn);
    const row = state.sql.payments.find((row) => row.orderId === id);
    if (row.method === "COD" && row.status === "PENDING") row.status = "PAID";
  },
  async restoreFlashSale() { throw new Error("unexpected flash-sale operation in normal-cart tests"); },
};

mock.module(new URL("../src/db/oracle.js", import.meta.url).href, { namedExports: { withTransaction } });
mock.module(new URL("../src/db/mongo.js", import.meta.url).href, { namedExports: {
  col(name) { assert.equal(name, "carts"); return cartCollection; },
} });
mock.module(new URL("../src/modules/orders/orders.repository.js", import.meta.url).href, { namedExports: repository });
const service = await import("../src/modules/orders/orders.service.js");
const { cleanupItemFilter } = await import("../src/modules/orders/cart-cleanup.repository.js");

beforeEach(() => {
  state = {
    nextOrderId: 100, inTransaction: false, events: [], cleanupCalls: [],
    sql: {
      products: [
        { productId: 1, shopId: 10, name: "Product A", price: 100_001, stock: 10, soldCount: 0, status: "ACTIVE" },
        { productId: 2, shopId: 20, name: "Product B", price: 200_000, stock: 10, soldCount: 0, status: "ACTIVE" },
      ],
      shops: [{ shopId: 10, ownerId: sellerId, name: "Shop A", status: "ACTIVE" }, { shopId: 20, ownerId: 43, name: "Shop B", status: "ACTIVE" }],
      vouchers: [{ voucherId: 50, code: "SAVE10", shopId: 10, discountType: "PERCENT", discountValue: 10,
        minOrderValue: 0, maxDiscount: null, quantity: 2, usedCount: 0, inDate: 1 }],
      orders: [], items: [], payments: [], requests: [],
    },
    cart: { userId: buyerId, items: [
      { productId: 2, shopId: 20, quantity: 1, selected: true, revision: "revision-b" },
      { productId: 1, shopId: 10, quantity: 2, selected: true, revision: "revision-a" },
      { productId: 3, shopId: 10, quantity: 1, selected: false, revision: "revision-unselected" },
    ] },
  };
});

function input(patch = {}) {
  return checkoutBody.parse({ requestId: "20eb6d46-57e6-4aec-817f-c1e18a3aaf72", productIds: [2, 1],
    receiverName: "Buyer Demo", receiverPhone: "0901234567", shippingAddress: "268 Ly Thuong Kiet, HCM",
    paymentMethod: "COD", vouchers: [{ shopId: 10, code: "SAVE10" }], ...patch });
}

test("two-shop checkout commits once; cleanup happens after commit and keeps unselected items", async () => {
  const result = await service.checkout(buyerId, input());
  assert.equal(result.orders.length, 2);
  assert.deepEqual(result.orders.map((row) => row.shopId), [10, 20]);
  assert.deepEqual(state.sql.orders.map((row) => row.total), [180_002, 200_000]);
  assert.equal(state.sql.payments.length, 2);
  assert.deepEqual(state.sql.products.map((row) => row.stock), [8, 9]);
  assert.equal(voucher(50).usedCount, 1);
  assert.deepEqual(state.cart.items.map((row) => row.productId), [3]);
  assert.equal(state.events.filter((event) => event === "commit").length, 1);
  assert.ok(state.events.indexOf("commit") < state.events.indexOf("mongo:cleanup"));
  assert.equal(state.cleanupCalls[0].options.writeConcern.w, "majority");
  assert.equal(state.cleanupCalls[0].options.maxTimeMS, 5000);
  assert.equal(state.cleanupCalls[0].options.writeConcern.wtimeoutMS, 5000);
  assert.equal(request(result.checkoutId).cleanupDone, 1);
});

test("stock failure in shop two rolls back shop one, payments, voucher usage and outbox; cart untouched", async () => {
  product(2).stock = 0;
  const sqlBefore = copy(state.sql);
  const cartBefore = copy(state.cart);
  await assert.rejects(service.checkout(buyerId, input()), (err) => err.status === 409 && err.details.productId === 2 && /Product B/.test(err.message));
  assert.deepEqual(state.sql, sqlBefore);
  assert.deepEqual(state.cart, cartBefore);
  assert.deepEqual(state.events.slice(-1), ["rollback"]);
  assert.ok(state.events.includes("reserve:1"), "failure really follows an earlier product mutation");
  assert.equal(state.cleanupCalls.length, 0);
});

test("payment failure after order/items insertion rolls back all checkout work", async () => {
  state.failPaymentShop = 20;
  const before = copy(state.sql);
  await assert.rejects(service.checkout(buyerId, input()), /payment insert failure/);
  assert.deepEqual(state.sql, before);
  assert.equal(state.cleanupCalls.length, 0);
});

test("postcommit Mongo outage returns successful orders and durable pending cleanup; replay fixes cleanup without reserving twice", async (t) => {
  t.mock.method(console, "error", () => {});
  state.failMongoCleanup = true;
  const body = input();
  const first = await service.checkout(buyerId, body);
  assert.equal(first.cartCleanupPending, true);
  assert.equal(state.sql.orders.length, 2);
  assert.equal(request(body.requestId).cleanupDone, 0);
  assert.equal(state.cart.items.length, 3);
  const afterCommit = copy(state.sql.products);
  state.failMongoCleanup = false;
  const replay = await service.checkout(buyerId, body);
  assert.equal(replay.replayed, true);
  assert.equal(replay.cartCleanupPending, false);
  assert.deepEqual(replay.orders, first.orders);
  assert.deepEqual(state.sql.products, afterCommit);
  assert.equal(state.events.filter((event) => event.startsWith("reserve:")).length, 2);
  assert.equal(state.sql.orders.length, 2);
  assert.equal(request(body.requestId).cleanupDone, 1);
});

test("a new checkout key is blocked while an earlier committed cart cleanup still fails", async (t) => {
  t.mock.method(console, "error", () => {});
  state.failMongoCleanup = true;
  await service.checkout(buyerId, input());
  const before = copy(state.sql);
  await assert.rejects(service.checkout(buyerId, input({ requestId: "98e48b2b-85ae-4ee9-a1da-35581af73e12" })), (err) => err.status === 503 && err.code === "CART_CLEANUP_PENDING");
  assert.deepEqual(state.sql, before);
});

test("replaying a key with changed content is rejected; product ID ordering alone is harmless", async () => {
  const first = await service.checkout(buyerId, input());
  const before = copy(state.sql);
  await assert.rejects(service.checkout(buyerId, input({ shippingAddress: "A different receiver address" })), (err) => err.status === 409);
  assert.deepEqual(state.sql, before);
  const replay = await service.checkout(buyerId, input({ productIds: [1, 2] }));
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.orders, first.orders);
  assert.deepEqual(state.sql, before);
});

test("an item edited after the checkout snapshot survives cart cleanup", async () => {
  state.beforeCleanup = () => {
    const item = state.cart.items.find((item) => item.productId === 1);
    item.quantity = 3; item.revision = "new-edit";
  };
  await service.checkout(buyerId, input());
  assert.deepEqual(state.cart.items.map((row) => row.productId), [1, 3]);
  assert.equal(state.cart.items[0].quantity, 3);
  assert.ok(state.cleanupCalls[0].update.$pull.items.$or.some((filter) => filter.productId === 1 && filter.revision === "revision-a"));
});

test("PENDING cancellation restores its stock and voucher once, leaving the other shop untouched", async () => {
  const checkout = await service.checkout(buyerId, input());
  const id = checkout.orders[0].orderId;
  const cancelled = await service.cancelOrder(buyerId, id);
  assert.equal(cancelled.status, "CANCELLED");
  assert.deepEqual(state.sql.products.map((row) => row.stock), [10, 9]);
  assert.equal(voucher(50).usedCount, 0);
  assert.equal(state.sql.payments.find((row) => row.orderId === id).status, "FAILED");
  const after = copy(state.sql);
  await assert.rejects(service.cancelOrder(buyerId, id), (err) => err.status === 409);
  assert.deepEqual(state.sql, after);
});

test("cancellation rejects non-PENDING and foreign orders without changing stock/vouchers", async () => {
  const checkout = await service.checkout(buyerId, input());
  const id = checkout.orders[0].orderId;
  order(id).status = "CONFIRMED";
  const before = copy(state.sql);
  await assert.rejects(service.cancelOrder(buyerId, id), (err) => err.status === 409);
  await assert.rejects(service.cancelOrder(999, id), (err) => err.status === 404);
  assert.deepEqual(state.sql, before);
});

test("failed voucher restoration rolls back earlier cancellation stock restoration", async () => {
  const checkout = await service.checkout(buyerId, input());
  voucher(50).usedCount = 0; // Simulate inconsistent pre-existing data.
  const before = copy(state.sql);
  await assert.rejects(service.cancelOrder(buyerId, checkout.orders[0].orderId), (err) => err.status === 409);
  assert.deepEqual(state.sql, before);
});

test("seller progression cannot skip or reverse states and collects COD only at delivery", async () => {
  const checkout = await service.checkout(buyerId, input());
  const id = checkout.orders[0].orderId;
  await assert.rejects(service.updateSellerStatus(sellerId, id, "SHIPPING"), (err) => err.status === 409);
  for (const status of ["CONFIRMED", "SHIPPING", "DELIVERED"]) {
    const updated = await service.updateSellerStatus(sellerId, id, status);
    assert.equal(updated.status, status);
    assert.equal(updated.paymentStatus, status === "DELIVERED" ? "PAID" : "PENDING");
  }
  const before = copy(state.sql);
  await assert.rejects(service.updateSellerStatus(sellerId, id, "CONFIRMED"), (err) => err.status === 409);
  assert.deepEqual(state.sql, before);
});

test("seller cannot change another shop's order; offline bank payments stay pending on delivery", async () => {
  const checkout = await service.checkout(buyerId, input({ paymentMethod: "BANK" }));
  const before = copy(state.sql);
  await assert.rejects(service.updateSellerStatus(sellerId, checkout.orders[1].orderId, "CONFIRMED"), (err) => err.status === 404);
  assert.deepEqual(state.sql, before);
  for (const status of ["CONFIRMED", "SHIPPING", "DELIVERED"]) await service.updateSellerStatus(sellerId, checkout.orders[0].orderId, status);
  assert.equal(detail(checkout.orders[0].orderId).paymentStatus, "PENDING");
});

test("checkout schema rejects duplicate IDs, duplicate shop vouchers and caller-supplied price/total", () => {
  const valid = input();
  for (const patch of [
    { productIds: [1, 1] }, { productIds: [] }, { productIds: [{ $gt: 0 }] },
    { vouchers: [{ shopId: 10, code: "A" }, { shopId: 10, code: "B" }] },
    { price: 1 }, { total: 1 }, { shippingFee: -100 }, { paymentMethod: "PAID" },
  ]) assert.equal(checkoutBody.safeParse({ ...valid, ...patch }).success, false, JSON.stringify(patch));
  assert.equal(statusBody.safeParse({ status: "CANCELLED" }).success, false);
});

test("order date filters reject invalid calendar dates and reversed ranges, while valid leap days work", () => {
  assert.equal(orderFilters.safeParse({ from: "2024-02-29", to: "2024-02-29" }).success, true);
  assert.equal(orderFilters.safeParse({ status: "", from: "", to: "" }).success, true);
  for (const filter of [{ from: "2026-02-29" }, { to: "2026-04-31" }, { from: "2026-13-01" },
    { from: "2026-11-13", to: "2026-11-12" }, { from: "2026-11-13' OR 1=1--" },
  ]) assert.equal(orderFilters.safeParse(filter).success, false, JSON.stringify(filter));
});

test("cleanup filters distinguish revised items from legacy snapshots without broad product-only removal", () => {
  assert.deepEqual(cleanupItemFilter({ productId: 1, revision: "original" }), { productId: 1, revision: "original" });
  const time = "2026-11-13T00:00:00.000Z";
  const legacy = cleanupItemFilter({ productId: 2, quantity: 2, selected: true, addedAt: time });
  assert.deepEqual(legacy, { productId: 2, revision: { $exists: false }, quantity: 2, selected: true, addedAt: new Date(time) });
  assert.equal(matches({ productId: 2, quantity: 3, selected: true, addedAt: time }, legacy), false);
  assert.equal(matches({ productId: 2, quantity: 2, selected: true, addedAt: time, revision: "readded" }, legacy), false);
  const oldest = cleanupItemFilter({ productId: 3, quantity: 1 });
  assert.deepEqual(oldest.selected, { $exists: false });
  assert.deepEqual(oldest.addedAt, { $exists: false });
});
