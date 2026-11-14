// =====================================================================
// Topic 04 · Concurrency control — 200 request ĐỒNG THỜI tranh 10 suất, so sánh 4 cách trên cả 2 DBMS.
// Gọi thẳng vào DB (không qua API) để đo đúng chi phí của từng cơ chế.
//
//   node topics/04-concurrency/load/oversell-bench.mjs                 mặc định 200 request, 10 suất, 5 lần đo
//   node topics/04-concurrency/load/oversell-bench.mjs --requests=500 --qty=20 --runs=5 --pool=50
//
// Cần: docker compose up (Oracle + Mongo replica set) và đã chạy oracle/00_setup.sql
//      (npm run topic -- 04-concurrency --file=00).
// Kết quả: bảng trên màn hình + topics/04-concurrency/results/oversell-bench.csv
// =====================================================================
import oracledb from "oracledb";
import { MongoClient } from "mongodb";
import { writeCsv } from "../../_tools/bench.mjs";

const arg = (name, def) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? def);
const REQUESTS = arg("requests", 200);
const QTY = arg("qty", 10);
const RUNS = arg("runs", 5);
const POOL = arg("pool", 50);   // ghi rõ trong README: pool nhỏ (vd 4) làm request xếp hàng, giảm tranh chấp thật
const MAX_RETRY = 50;

const ora = {
  user: process.env.ORACLE_USER || "bkmart",
  password: process.env.ORACLE_PASSWORD || "bkmart123",
  connectString: process.env.ORACLE_CONNECT_STRING || "localhost:1521/FREEPDB1",
};
const MONGO_URI = process.env.MONGO_URI || "mongodb://localhost:27017/?replicaSet=rs0";
const tick = () => new Promise((r) => setImmediate(r));   // nhường event loop: mở rộng "cửa sổ" race như mạng thật

// ---------------------------------------------------------------- Oracle
const ORACLE = {
  async naive(conn, buyer) {
    const r = await conn.execute(`SELECT stock FROM exp_flash_stock WHERE product_id = 1`);
    const stock = r.rows[0][0];
    await tick();
    if (stock <= 0) return false;
    await conn.execute(`UPDATE exp_flash_stock SET stock = :s WHERE product_id = 1`, { s: stock - 1 });
    await conn.execute(`INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, :b, 'naive')`, { b: buyer });
    await conn.commit();
    return true;
  },
  async conditional(conn, buyer) {
    const r = await conn.execute(`UPDATE exp_flash_stock SET stock = stock - 1 WHERE product_id = 1 AND stock > 0`);
    if (r.rowsAffected === 0) { await conn.rollback(); return false; }
    await conn.execute(`INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, :b, 'conditional')`, { b: buyer });
    await conn.commit();
    return true;
  },
  async forUpdate(conn, buyer) {
    const r = await conn.execute(`SELECT stock FROM exp_flash_stock WHERE product_id = 1 FOR UPDATE`);
    const stock = r.rows[0][0];
    await tick();
    if (stock <= 0) { await conn.rollback(); return false; }
    await conn.execute(`UPDATE exp_flash_stock SET stock = :s WHERE product_id = 1`, { s: stock - 1 });
    await conn.execute(`INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, :b, 'for_update')`, { b: buyer });
    await conn.commit();
    return true;
  },
  async serializable(conn, buyer, stats) {
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      try {
        await conn.execute(`SET TRANSACTION ISOLATION LEVEL SERIALIZABLE`);
        const r = await conn.execute(`SELECT stock FROM exp_flash_stock WHERE product_id = 1`);
        const stock = r.rows[0][0];
        await tick();
        if (stock <= 0) { await conn.rollback(); return false; }
        await conn.execute(`UPDATE exp_flash_stock SET stock = :s WHERE product_id = 1`, { s: stock - 1 });
        await conn.execute(`INSERT INTO exp_flash_orders (product_id, buyer, strategy) VALUES (1, :b, 'serializable')`, { b: buyer });
        await conn.commit();
        return true;
      } catch (err) {
        await conn.rollback();
        if (err.errorNum !== 8177) throw err;         // ORA-08177: can't serialize access -> thử lại
        stats.retries++;
      }
    }
    stats.gaveUp++;
    return false;
  },
};

async function oracleReset(pool) {
  const c = await pool.getConnection();
  await c.execute(`UPDATE exp_flash_stock SET stock = :q, version = 0 WHERE product_id = 1`, { q: QTY });
  await c.execute(`DELETE FROM exp_flash_orders`);
  await c.commit();
  await c.close();
}
async function oracleState(pool) {
  const c = await pool.getConnection();
  const s = (await c.execute(`SELECT stock FROM exp_flash_stock WHERE product_id = 1`)).rows[0][0];
  const o = (await c.execute(`SELECT COUNT(*) FROM exp_flash_orders`)).rows[0][0];
  await c.close();
  return { finalStock: s, orders: o };
}

// ---------------------------------------------------------------- MongoDB
const MONGO = {
  async naive({ stock, orders }, buyer) {
    const d = await stock.findOne({ _id: 1 });
    await tick();
    if (d.qty <= 0) return false;
    await stock.updateOne({ _id: 1 }, { $set: { qty: d.qty - 1 } });
    await orders.insertOne({ productId: 1, buyer, strategy: "naive" });
    return true;
  },
  async conditional({ stock, orders }, buyer) {
    const d = await stock.findOneAndUpdate({ _id: 1, qty: { $gt: 0 } }, { $inc: { qty: -1 } });
    if (!d) return false;
    await orders.insertOne({ productId: 1, buyer, strategy: "conditional" });
    return true;
  },
  // Không có SELECT ... FOR UPDATE: dùng optimistic locking bằng version + retry
  async optimistic({ stock, orders }, buyer, stats) {
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      const d = await stock.findOne({ _id: 1 });
      await tick();
      if (d.qty <= 0) return false;
      const r = await stock.updateOne({ _id: 1, version: d.version }, { $set: { qty: d.qty - 1 }, $inc: { version: 1 } });
      if (r.modifiedCount === 1) {
        await orders.insertOne({ productId: 1, buyer, strategy: "optimistic" });
        return true;
      }
      stats.retries++;
    }
    stats.gaveUp++;
    return false;
  },
  // Multi-document transaction (đọc -> ghi kho + ghi đơn). WriteConflict -> withTransaction tự retry.
  async transaction({ client, stock, orders }, buyer, stats) {
    const session = client.startSession();
    let sold = false, attempts = 0;
    try {
      await session.withTransaction(async () => {
        attempts++;
        sold = false;
        const d = await stock.findOne({ _id: 1 }, { session });
        if (d.qty <= 0) return;
        await stock.updateOne({ _id: 1 }, { $inc: { qty: -1 } }, { session });
        await orders.insertOne({ productId: 1, buyer, strategy: "transaction" }, { session });
        sold = true;
      }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    } catch {
      stats.gaveUp++;
      sold = false;
    } finally {
      stats.retries += Math.max(0, attempts - 1);
      await session.endSession();
    }
    return sold;
  },
};

async function mongoReset(ctx) {
  await ctx.stock.deleteMany({});
  await ctx.orders.deleteMany({});
  await ctx.stock.insertOne({ _id: 1, qty: QTY, version: 0 });
}
async function mongoState(ctx) {
  return { finalStock: (await ctx.stock.findOne({ _id: 1 })).qty, orders: await ctx.orders.countDocuments() };
}

// ---------------------------------------------------------------- Chạy
async function round(dbms, strategy, attemptFn, reset, state) {
  await reset();
  const stats = { retries: 0, gaveUp: 0, errors: 0 };
  const t0 = performance.now();
  const results = await Promise.all(Array.from({ length: REQUESTS }, (_, i) =>
    attemptFn(`u${i}`, stats).catch((e) => { stats.errors++; stats.lastError = e.message.split("\n")[0]; return false; })));
  const ms = performance.now() - t0;
  const s = await state();
  return { dbms, strategy, success: results.filter(Boolean).length, ...s, ms, ...stats };
}

async function measure(dbms, strategy, attemptFn, reset, state) {
  await round(dbms, strategy, attemptFn, reset, state);       // làm nóng, bỏ kết quả
  const rs = [];
  for (let i = 0; i < RUNS; i++) rs.push(await round(dbms, strategy, attemptFn, reset, state));
  const avg = (k) => rs.reduce((a, r) => a + r[k], 0) / rs.length;
  const oversold = rs.filter((r) => r.orders > QTY || r.finalStock < 0 || r.orders + r.finalStock !== QTY).length;
  return {
    dbms, strategy, requests: REQUESTS, qty: QTY, runs: RUNS,
    avgSuccess: avg("success").toFixed(1), maxOrders: Math.max(...rs.map((r) => r.orders)),
    minFinalStock: Math.min(...rs.map((r) => r.finalStock)),
    inconsistentRuns: `${oversold}/${RUNS}`,
    avgMs: avg("ms").toFixed(1), throughputReqPerSec: (REQUESTS / (avg("ms") / 1000)).toFixed(0),
    avgRetries: avg("retries").toFixed(1), errors: rs.reduce((a, r) => a + r.errors, 0),
    lastError: rs.find((r) => r.lastError)?.lastError || "",
  };
}

const rows = [];
console.log(`${REQUESTS} request đồng thời / ${QTY} suất / ${RUNS} lần đo (bỏ 1 lần làm nóng) · Oracle poolMax=${POOL}\n`);

const pool = await oracledb.createPool({ ...ora, poolMin: POOL, poolMax: POOL, poolIncrement: 0, queueTimeout: 120000 });
const withConn = (fn) => async (buyer, stats) => {
  const conn = await pool.getConnection();
  try { return await fn(conn, buyer, stats); } finally { await conn.close(); }
};
for (const [name, fn] of Object.entries(ORACLE)) {
  process.stdout.write(`[oracle] ${name} ... `);
  const r = await measure("Oracle", name, withConn(fn), () => oracleReset(pool), () => oracleState(pool));
  rows.push(r); console.log(`${r.avgMs} ms`);
}
await pool.close(0);

const client = new MongoClient(MONGO_URI, { maxPoolSize: POOL });
await client.connect();
const mdb = client.db(process.env.MONGO_DB || "bkmart");
const ctx = { client, stock: mdb.collection("exp_flash_stock"), orders: mdb.collection("exp_flash_orders") };
for (const [name, fn] of Object.entries(MONGO)) {
  process.stdout.write(`[mongo]  ${name} ... `);
  const r = await measure("MongoDB", name, (b, s) => fn(ctx, b, s), () => mongoReset(ctx), () => mongoState(ctx));
  rows.push(r); console.log(`${r.avgMs} ms`);
}
await client.close();

console.log();
console.table(rows.map(({ lastError, requests, qty, runs, ...r }) => r));
console.log("inconsistentRuns = số lần đo có oversell hoặc (số đơn + tồn kho cuối) ≠ số suất ban đầu (lost update).");
writeCsv("04-concurrency", "oversell-bench.csv", rows);
