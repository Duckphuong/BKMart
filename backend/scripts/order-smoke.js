// Real Oracle + MongoDB integration checks. Fixtures belong to this run only.
// Standalone: node backend/scripts/order-smoke.js (backend must already be running).
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import jwt from "jsonwebtoken";
import oracledb from "oracledb";
import { MongoClient } from "mongodb";
import { env } from "../src/config/env.js";

export async function runOrderSmoke({ call, check, expect }) {
  let conn, mongoClient, mongo, ready = false;
  const ids = { users: [], shops: [], products: [], categories: [], vouchers: [] };
  const runTag = randomUUID().slice(0, 8);
  const fixture = {};
  const rows = async (sql, binds = {}) => (await conn.execute(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
  const scalar = async (sql, binds = {}) => Object.values((await rows(sql, binds))[0])[0];
  const insert = async (table, columns, values, binds) => {
    const pk = { users: "user_id", shops: "shop_id", products: "product_id", categories: "category_id", vouchers: "voucher_id" }[table];
    const result = await conn.execute(`INSERT INTO ${table} (${columns}) VALUES (${values}) RETURNING ${pk} INTO :newId`, {
      ...binds, newId: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
    });
    const id = result.outBinds.newId[0];
    ids[table].push(id);
    return id;
  };
  const tokenFor = (id, role, shopId = null) => jwt.sign({ sub: id, role, shopId, email: `${runTag}@smoke.invalid`, name: "Order Smoke" }, env.jwtSecret, { expiresIn: "10m" });
  const requestBody = (productIds, extra = {}) => ({
    requestId: randomUUID(), productIds, receiverName: "Người nhận Smoke", receiverPhone: "0901234567",
    shippingAddress: "268 Lý Thường Kiệt, TP.HCM", paymentMethod: "COD", ...extra,
  });
  const add = async (token, productId, quantity = 1) => {
    const r = await call("POST", "/cart/items", { token, body: { productId, quantity } });
    expect([200, 201].includes(r.status), `add cart ${productId}: ${r.status} ${JSON.stringify(r.data)}`);
  };
  const snapshot = async () => ({
    orders: await scalar("SELECT COUNT(*) FROM orders WHERE buyer_id = :id", { id: fixture.buyerId }),
    items: await scalar("SELECT COUNT(*) FROM order_items i JOIN orders o ON o.order_id = i.order_id WHERE o.buyer_id = :id", { id: fixture.buyerId }),
    payments: await scalar("SELECT COUNT(*) FROM payments p JOIN orders o ON o.order_id = p.order_id WHERE o.buyer_id = :id", { id: fixture.buyerId }),
    stock: await scalar("SELECT stock FROM products WHERE product_id = :id", { id: fixture.productA }),
    voucher: await scalar("SELECT used_count FROM vouchers WHERE voucher_id = :id", { id: fixture.voucherId }),
  });

  try {
    await check("F6/F7 tạo fixture riêng cho lượt chạy (không sửa đơn/sản phẩm seed)", async () => {
      const { user, password, connectString } = env.oracle;
      conn = await oracledb.getConnection({ user, password, connectString });
      mongoClient = new MongoClient(env.mongo.uri, { serverSelectionTimeoutMS: 10000 });
      await mongoClient.connect();
      mongo = mongoClient.db(env.mongo.db);
      for (const [key, role] of [["buyerId", "BUYER"], ["otherBuyerId", "BUYER"], ["sellerAId", "SELLER"], ["sellerBId", "SELLER"]]) {
        fixture[key] = await insert("users", "email,password_hash,full_name,role", ":email,:hash,:name,:role", {
          email: `${key}-${runTag}@smoke.invalid`, hash: "fixture-not-for-login", name: `Order Smoke ${key}`, role,
        });
      }
      fixture.shopA = await insert("shops", "owner_id,name", ":owner,:name", { owner: fixture.sellerAId, name: `Smoke A ${runTag}` });
      fixture.shopB = await insert("shops", "owner_id,name", ":owner,:name", { owner: fixture.sellerBId, name: `Smoke B ${runTag}` });
      fixture.category = await insert("categories", "name,slug", ":name,:slug", { name: `Smoke ${runTag}`, slug: `order-smoke-${runTag}` });
      for (const [key, shopId, price, stock] of [["productA", fixture.shopA, 100000, 8], ["productB", fixture.shopB, 200000, 8], ["lastUnit", fixture.shopA, 50000, 1], ["replayProduct", fixture.shopA, 70000, 3]]) {
        fixture[key] = await insert("products", "shop_id,category_id,name,price,stock", ":shop,:category,:name,:price,:stock", {
          shop: shopId, category: fixture.category, name: `Order Smoke ${key} ${runTag}`, price, stock,
        });
      }
      fixture.voucherCode = `SMOKE${runTag.toUpperCase()}`;
      fixture.voucherId = await insert("vouchers", "code,shop_id,discount_type,discount_value,min_order_value,quantity,start_at,end_at",
        ":code,:shop,'FIXED',10000,50000,2,SYSTIMESTAMP - INTERVAL '1' DAY,SYSTIMESTAMP + INTERVAL '1' DAY",
        { code: fixture.voucherCode, shop: fixture.shopA });
      await conn.commit();
      fixture.buyerToken = tokenFor(fixture.buyerId, "BUYER");
      fixture.otherToken = tokenFor(fixture.otherBuyerId, "BUYER");
      fixture.sellerAToken = tokenFor(fixture.sellerAId, "SELLER", fixture.shopA);
      fixture.sellerBToken = tokenFor(fixture.sellerBId, "SELLER", fixture.shopB);
      ready = true;
    });
    if (!ready) return;

    await check("F6 checkout không token -> 401", async () => {
      const r = await call("POST", "/orders/checkout", { body: requestBody([fixture.productA]) });
      expect(r.status === 401, `${r.status} ${JSON.stringify(r.data)}`);
    });

    await check("F6 voucher khả dụng được lọc theo shop và giá trị giỏ", async () => {
      const r = await call("GET", `/vouchers/available?shopId=${fixture.shopA}&subtotal=200000`, { token: fixture.buyerToken });
      expect(r.status === 200 && r.data.items.some((v) => v.code === fixture.voucherCode), `${r.status} ${JSON.stringify(r.data)}`);
      const wrongShop = await call("GET", `/vouchers/available?shopId=${fixture.shopB}&subtotal=200000`, { token: fixture.buyerToken });
      expect(wrongShop.status === 200 && !wrongShop.data.items.some((v) => v.code === fixture.voucherCode), JSON.stringify(wrongShop));
    });

    await check("F6 checkout 2 shop -> 2 đơn, items/payment/kho/voucher khớp và giỏ đã dọn", async () => {
      await add(fixture.buyerToken, fixture.productA, 2);
      await add(fixture.buyerToken, fixture.productB, 3);
      fixture.successBody = requestBody([fixture.productA, fixture.productB], { vouchers: [{ shopId: fixture.shopA, code: fixture.voucherCode }] });
      const r = await call("POST", "/orders/checkout", { token: fixture.buyerToken, body: fixture.successBody });
      expect(r.status === 201 && r.data.orders.length === 2, `${r.status} ${JSON.stringify(r.data)}`);
      fixture.orders = r.data.orders;
      fixture.orderA = fixture.orders.find((o) => o.shopId === fixture.shopA)?.orderId;
      fixture.orderB = fixture.orders.find((o) => o.shopId === fixture.shopB)?.orderId;
      expect(fixture.orderA && fixture.orderB && fixture.orderA !== fixture.orderB, JSON.stringify(fixture.orders));
      expect(fixture.orders.reduce((n, o) => n + o.total, 0) === 790000, `Tổng tiền sai ${JSON.stringify(fixture.orders)}`);
      const state = await snapshot();
      expect(JSON.stringify(state) === JSON.stringify({ orders: 2, items: 2, payments: 2, stock: 6, voucher: 1 }), JSON.stringify(state));
      expect(await scalar("SELECT stock FROM products WHERE product_id = :id", { id: fixture.productB }) === 5, "Kho shop B sai");
      const cart = await call("GET", "/cart", { token: fixture.buyerToken });
      expect(cart.status === 200 && cart.data.summary.itemCount === 0, JSON.stringify(cart));
    });

    await check("F6 retry cùng requestId không sinh thêm đơn; đổi nội dung cùng key -> 409", async () => {
      expect(fixture.orders?.length === 2, "Checkout trước chưa thành công");
      const before = await snapshot();
      const replay = await call("POST", "/orders/checkout", { token: fixture.buyerToken, body: fixture.successBody });
      expect([200, 201].includes(replay.status), `${replay.status} ${JSON.stringify(replay.data)}`);
      expect(replay.data.orders.map((o) => o.orderId).sort().join() === fixture.orders.map((o) => o.orderId).sort().join(), "Replay trả đơn khác");
      const conflict = await call("POST", "/orders/checkout", { token: fixture.buyerToken, body: { ...fixture.successBody, receiverName: "Người khác" } });
      expect(conflict.status === 409, `${conflict.status} ${JSON.stringify(conflict.data)}`);
      expect(JSON.stringify(await snapshot()) === JSON.stringify(before), "Retry làm thay đổi DB");
    });

    await check("F7 buyer/seller thấy đúng đơn; người khác không đọc/sửa được", async () => {
      expect(fixture.orderA && fixture.orderB, "Chưa có đơn để kiểm tra");
      const buyerList = await call("GET", "/orders?status=PENDING&page=1&pageSize=10", { token: fixture.buyerToken });
      expect(buyerList.status === 200 && buyerList.data.total === 2 && buyerList.data.items.every((o) => o.items.length > 0), JSON.stringify(buyerList));
      const sellerList = await call("GET", "/seller/orders?page=1&pageSize=10", { token: fixture.sellerAToken });
      expect(sellerList.status === 200 && sellerList.data.total === 1 && sellerList.data.items[0].orderId === fixture.orderA, JSON.stringify(sellerList));
      const detail = await call("GET", `/orders/${fixture.orderA}`, { token: fixture.buyerToken });
      expect(detail.status === 200 && detail.data.receiverPhone === "0901234567" && detail.data.items.length === 1, JSON.stringify(detail));
      const outsider = await call("GET", `/orders/${fixture.orderA}`, { token: fixture.otherToken });
      expect(outsider.status === 404, `Lộ đơn người khác: ${outsider.status}`);
      const otherSeller = await call("PATCH", `/seller/orders/${fixture.orderA}/status`, { token: fixture.sellerBToken, body: { status: "CONFIRMED" } });
      expect(otherSeller.status === 404, `Shop khác sửa được: ${otherSeller.status}`);
      const badDate = await call("GET", "/orders?from=not-a-date", { token: fixture.buyerToken });
      expect(badDate.status === 400, `Ngày sai không bị chặn: ${badDate.status}`);
    });

    await check("F7 hủy PENDING hoàn kho và lượt voucher đúng một lần", async () => {
      expect(fixture.orderA, "Chưa có đơn để hủy");
      const r = await call("POST", `/orders/${fixture.orderA}/cancel`, { token: fixture.buyerToken });
      expect(r.status === 200 && r.data.status === "CANCELLED", JSON.stringify(r));
      const state = await snapshot();
      expect(state.stock === 8 && state.voucher === 0, JSON.stringify(state));
      expect(await scalar("SELECT sold_count FROM products WHERE product_id = :id", { id: fixture.productA }) === 0, "sold_count chưa hoàn");
      const again = await call("POST", `/orders/${fixture.orderA}/cancel`, { token: fixture.buyerToken });
      expect([200, 409].includes(again.status), JSON.stringify(again));
      expect(JSON.stringify(await snapshot()) === JSON.stringify(state), "Hủy hai lần làm hoàn kho/voucher hai lần");
    });

    await check("F7 seller chỉ tiến từng bước; buyer không hủy đơn đã xác nhận", async () => {
      expect(fixture.orderB, "Chưa có đơn để chuyển trạng thái");
      const skip = await call("PATCH", `/seller/orders/${fixture.orderB}/status`, { token: fixture.sellerBToken, body: { status: "SHIPPING" } });
      expect(skip.status === 409, `Bỏ bước được chấp nhận: ${skip.status}`);
      for (const status of ["CONFIRMED", "SHIPPING", "DELIVERED"]) {
        const r = await call("PATCH", `/seller/orders/${fixture.orderB}/status`, { token: fixture.sellerBToken, body: { status } });
        expect(r.status === 200 && r.data.status === status, `${status}: ${r.status} ${JSON.stringify(r.data)}`);
        if (status === "CONFIRMED") {
          const cancel = await call("POST", `/orders/${fixture.orderB}/cancel`, { token: fixture.buyerToken });
          expect(cancel.status === 409, `Hủy đơn CONFIRMED: ${cancel.status}`);
        }
      }
    });

    await check("F6 món shop thứ hai hết hàng -> rollback orders/items/payments/kho/voucher, giữ giỏ", async () => {
      await add(fixture.buyerToken, fixture.productA);
      await add(fixture.buyerToken, fixture.productB);
      await conn.execute("UPDATE products SET stock = 0 WHERE product_id = :id", { id: fixture.productB });
      await conn.commit();
      const before = await snapshot();
      const r = await call("POST", "/orders/checkout", { token: fixture.buyerToken, body: requestBody([fixture.productA, fixture.productB], {
        vouchers: [{ shopId: fixture.shopA, code: fixture.voucherCode }],
      }) });
      expect(r.status === 409, `${r.status} ${JSON.stringify(r.data)}`);
      expect(JSON.stringify(r.data).includes(String(fixture.productB)), `Lỗi chưa chỉ rõ productId: ${JSON.stringify(r.data)}`);
      expect(JSON.stringify(await snapshot()) === JSON.stringify(before), "Rollback còn bản ghi rác hoặc trừ kho/voucher");
      const cart = await call("GET", "/cart", { token: fixture.buyerToken });
      expect(cart.status === 200 && cart.data.summary.itemCount === 2, "Checkout lỗi đã xóa giỏ");
    });

    await check("F6 hai người tranh món cuối: một thành công, một 409, kho không âm", async () => {
      await add(fixture.buyerToken, fixture.lastUnit);
      await add(fixture.otherToken, fixture.lastUnit);
      const results = await Promise.all([
        call("POST", "/orders/checkout", { token: fixture.buyerToken, body: requestBody([fixture.lastUnit]) }),
        call("POST", "/orders/checkout", { token: fixture.otherToken, body: requestBody([fixture.lastUnit]) }),
      ]);
      expect(results.map((r) => r.status).sort().join() === "201,409", JSON.stringify(results));
      expect(await scalar("SELECT stock FROM products WHERE product_id = :id", { id: fixture.lastUnit }) === 0, "Kho cuối sai");
      expect(await scalar("SELECT COUNT(*) FROM order_items WHERE product_id = :id", { id: fixture.lastUnit }) === 1, "Bán trùng món cuối");
    });

    await check("F6 hai request đồng thời cùng key chỉ tạo một đơn và trừ kho một lần", async () => {
      await add(fixture.buyerToken, fixture.replayProduct);
      const body = requestBody([fixture.replayProduct]);
      const results = await Promise.all([
        call("POST", "/orders/checkout", { token: fixture.buyerToken, body }),
        call("POST", "/orders/checkout", { token: fixture.buyerToken, body }),
      ]);
      expect(results.every((r) => [200, 201].includes(r.status)), JSON.stringify(results));
      expect(results[0].data.orders[0].orderId === results[1].data.orders[0].orderId, "Cùng key tạo hai đơn");
      expect(await scalar("SELECT stock FROM products WHERE product_id = :id", { id: fixture.replayProduct }) === 2, "Retry trừ kho hai lần");
      expect(await scalar("SELECT COUNT(*) FROM order_items WHERE product_id = :id", { id: fixture.replayProduct }) === 1, "Replay sinh item trùng");
    });
  } finally {
    await check("F6/F7 dọn toàn bộ fixture của lượt chạy trong finally", async () => {
      if (conn) {
        await conn.rollback();
        const hasRequests = await scalar("SELECT COUNT(*) FROM user_tables WHERE table_name = 'CHECKOUT_REQUESTS'");
        for (const id of ids.users) {
          if (hasRequests) await conn.execute("DELETE FROM checkout_requests WHERE buyer_id = :id", { id });
          await conn.execute("DELETE FROM orders WHERE buyer_id = :id", { id });
        }
        for (const table of ["products", "vouchers", "shops", "users", "categories"]) {
          const pk = { products: "product_id", vouchers: "voucher_id", shops: "shop_id", users: "user_id", categories: "category_id" }[table];
          for (const id of ids[table]) await conn.execute(`DELETE FROM ${table} WHERE ${pk} = :id`, { id });
        }
        await conn.commit();
      }
      if (mongo) {
        await mongo.collection("carts").deleteMany({ userId: { $in: ids.users } });
        await mongo.collection("activity_logs").deleteMany({ userId: { $in: ids.users } });
        await mongo.collection("product_details").deleteMany({ productId: { $in: ids.products } });
      }
    });
    if (conn) await conn.close();
    if (mongoClient) await mongoClient.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const base = process.env.API_URL || "http://localhost:4000/api";
  let passed = 0, failed = 0;
  const expect = (condition, message) => { if (!condition) throw new Error(message); };
  const check = async (name, fn) => {
    try { await fn(); passed++; console.log(`  ✓ ${name}`); }
    catch (error) { failed++; console.error(`  ✗ ${name}\n      ${error.message}`); }
  };
  const call = async (method, endpoint, { body, token } = {}) => {
    const res = await fetch(base + endpoint, {
      method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  await runOrderSmoke({ call, check, expect });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
