// Real DB recovery test. Only the post-COMMIT Mongo cleanup call is fault-injected.
// Does not stop databases or touch seed users/products. Deletes its fixtures in finally.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initOracle, closeOracle, getPool, exec, oracledb } from "../src/db/oracle.js";
import { initMongo, closeMongo, getDb } from "../src/db/mongo.js";
import { addItem, updateItem } from "../src/modules/cart/cart.service.js";
import { checkout } from "../src/modules/orders/orders.service.js";
import { checkoutBody } from "../src/modules/orders/orders.schema.js";

const tag = randomUUID().slice(0, 8);
const fixture = {};
let conn, db, originalCollection, failCleanup = false;
let checks = 0;
const check = (name, fn) => { fn(); checks++; console.log(`PASS ${name}`); };
const insert = async (table, columns, values, binds, pk) => {
  const result = await exec(conn, `INSERT INTO ${table} (${columns}) VALUES (${values}) RETURNING ${pk} INTO :id`,
    { ...binds, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } });
  return result.outBinds.id[0];
};
const scalar = async (sql, binds) => Object.values((await exec(conn, sql, binds)).rows[0])[0];
const body = () => checkoutBody.parse({ requestId: randomUUID(), productIds: [fixture.product], receiverName: "Recovery Smoke",
  receiverPhone: "0901234567", shippingAddress: "268 Lý Thường Kiệt, TP.HCM", paymentMethod: "COD" });

try {
  await initOracle();
  await initMongo();
  conn = await getPool().getConnection();
  db = getDb();
  fixture.buyer = await insert("users", "email,password_hash,full_name", ":email,'fixture-only','Recovery Buyer'", { email: `recovery-buyer-${tag}@smoke.invalid` }, "user_id");
  fixture.seller = await insert("users", "email,password_hash,full_name,role", ":email,'fixture-only','Recovery Seller','SELLER'", { email: `recovery-seller-${tag}@smoke.invalid` }, "user_id");
  fixture.category = await insert("categories", "name,slug", "'Recovery Smoke',:slug", { slug: `recovery-${tag}` }, "category_id");
  fixture.shop = await insert("shops", "owner_id,name", ":owner,:name", { owner: fixture.seller, name: `Recovery ${tag}` }, "shop_id");
  fixture.product = await insert("products", "shop_id,category_id,name,price,stock", ":shop,:category,'Recovery Product',100000,10", { shop: fixture.shop, category: fixture.category }, "product_id");
  await conn.commit();

  originalCollection = db.collection;
  db.collection = function (name, ...options) {
    const collection = originalCollection.call(this, name, ...options);
    if (name === "carts") {
      const update = collection.updateOne.bind(collection);
      collection.updateOne = async (filter, change, settings) => {
        if (failCleanup && change.$pull) throw new Error("INJECTED post-COMMIT Mongo cleanup outage");
        return update(filter, change, settings);
      };
    }
    return collection;
  };

  await addItem(fixture.buyer, { productId: fixture.product, quantity: 1 });
  failCleanup = true;
  const firstBody = body();
  const first = await checkout(fixture.buyer, firstBody);
  check("cleanup outage returns successful committed order with pending flag", () => assert.equal(first.cartCleanupPending, true));
  const committedCount = await scalar("SELECT COUNT(*) FROM orders WHERE buyer_id=:id", { id: fixture.buyer });
  const pendingCount = await scalar("SELECT COUNT(*) FROM checkout_requests WHERE buyer_id=:id AND cleanup_done=0", { id: fixture.buyer });
  check("independent Oracle connection sees committed order and durable cleanup record", () => { assert.equal(committedCount, 1); assert.equal(pendingCount, 1); });
  const unchangedCart = await db.collection("carts").findOne({ userId: fixture.buyer });
  check("failed cleanup retains purchased cart line", () => assert.equal(unchangedCart.items.length, 1));
  await assert.rejects(checkout(fixture.buyer, body()), (err) => err.status === 503);
  checks++; console.log("PASS new key blocked until previous cleanup is reconciled");
  failCleanup = false;
  const replay = await checkout(fixture.buyer, firstBody);
  check("same key recovers cleanup and returns original order ID", () => {
    assert.equal(replay.replayed, true); assert.equal(replay.cartCleanupPending, false);
    assert.equal(replay.orders[0].orderId, first.orders[0].orderId);
  });
  const afterStock = await scalar("SELECT stock FROM products WHERE product_id=:id", { id: fixture.product });
  const afterCount = await scalar("SELECT COUNT(*) FROM orders WHERE buyer_id=:id", { id: fixture.buyer });
  const cleaned = await db.collection("carts").findOne({ userId: fixture.buyer });
  check("recovery deletes cart once, without another order or stock decrement", () => {
    assert.equal(afterStock, 9); assert.equal(afterCount, 1); assert.equal(cleaned.items.length, 0);
  });

  await addItem(fixture.buyer, { productId: fixture.product, quantity: 1 });
  const secondBody = body();
  failCleanup = true;
  await checkout(fixture.buyer, secondBody);
  await updateItem(fixture.buyer, fixture.product, { quantity: 2, selected: false });
  failCleanup = false;
  const secondReplay = await checkout(fixture.buyer, secondBody);
  const edited = await db.collection("carts").findOne({ userId: fixture.buyer });
  check("recovery preserves a later edit by matching snapshot revision", () => {
    assert.equal(secondReplay.cartCleanupPending, false); assert.equal(edited.items.length, 1);
    assert.equal(edited.items[0].quantity, 2); assert.equal(edited.items[0].selected, false);
  });
  console.log(`${checks} recovery checks passed (real Oracle/Mongo; cleanup exception injected).`);
} catch (err) {
  console.error("Recovery smoke failed:", err);
  process.exitCode = 1;
} finally {
  if (db && originalCollection) db.collection = originalCollection;
  try {
    if (conn) {
      await conn.rollback();
      if (fixture.buyer) {
        await exec(conn, "DELETE FROM checkout_requests WHERE buyer_id=:id", { id: fixture.buyer });
        await exec(conn, "DELETE FROM orders WHERE buyer_id=:id", { id: fixture.buyer });
      }
      for (const [key, table, pk] of [["product", "products", "product_id"], ["shop", "shops", "shop_id"], ["buyer", "users", "user_id"], ["seller", "users", "user_id"], ["category", "categories", "category_id"]])
        if (fixture[key]) await exec(conn, `DELETE FROM ${table} WHERE ${pk}=:id`, { id: fixture[key] });
      await conn.commit();
    }
    if (db && fixture.buyer) {
      await db.collection("carts").deleteOne({ userId: fixture.buyer });
      await db.collection("activity_logs").deleteMany({ userId: fixture.buyer });
    }
    console.log("Recovery fixture cleanup complete.");
  } catch (err) { console.error("Recovery fixture cleanup failed:", err.message); process.exitCode = 1; }
  await conn?.close();
  await Promise.allSettled([closeOracle(), closeMongo()]);
}
