import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runBench, writeCsv } from "../_tools/bench.mjs";
import { parseTopicOptions } from "../_tools/topic-options.mjs";

const resultsDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "results");
const statusFile = path.join(resultsDirectory, "embedding-run-status.json");
const assert = (condition, message) => { if (!condition) throw new Error(message); };

// Same purchase in both modes: two product stock reservations, order, payment,
// snapshot isolation and majority+j commit. Only the storage of items differs.
export async function benchmarkEmbedding({ db, client, runs = 1000, log = console.log }) {
  assert(Number.isInteger(runs) && runs >= 1 && runs <= 100000, "--runs must be an integer from 1 to 100000");
  fs.mkdirSync(resultsDirectory, { recursive: true });
  const status = { startedAt: new Date().toISOString(), runs, warmup: 1, status: "running", database: db.databaseName };
  fs.writeFileSync(statusFile, JSON.stringify(status, null, 2) + "\n");
  const records = [];
  const products = db.collection("exp_t03_embed_bench_products");
  const orders = db.collection("exp_t03_embed_bench_orders");
  const items = db.collection("exp_t03_embed_bench_items");
  const payments = db.collection("exp_t03_embed_bench_payments");
  const collections = [products, orders, items, payments];
  try {
    // Pre-create the four experimental collections before starting any transaction.
    for (const collection of collections) await collection.updateOne({ _id: "setup" }, { $set: { setup: true } }, { upsert: true, writeConcern: { w: "majority", j: true } });
    for (const embedded of [false, true]) {
      for (const collection of collections) await collection.deleteMany({}, { writeConcern: { w: "majority" } });
      await products.insertMany([{ _id: 1, stock: runs + 10 }, { _id: 2, stock: 2 * (runs + 10) }], { writeConcern: { w: "majority" } });
      let orderId = 0;
      const session = client.startSession();
      try {
        records.push(await runBench(`[Mongo] items ${embedded ? "embedded" : "normalized"} + transaction`, async () => {
          const id = ++orderId;
          const snapshots = [
            { productId: 1, quantity: 1, unitPrice: 100000, productName: "Demo A" },
            { productId: 2, quantity: 2, unitPrice: 50000, productName: "Demo B" },
          ];
          await session.withTransaction(async () => {
            await orders.insertOne({ _id: id, total: 200000, ...(embedded ? { items: snapshots } : {}) }, { session });
            if (!embedded) await items.insertMany(snapshots.map((item) => ({ _id: { orderId: id, productId: item.productId }, orderId: id, ...item })), { session });
            for (const item of snapshots) {
              const stock = await products.updateOne({ _id: item.productId, stock: { $gte: item.quantity } }, { $inc: { stock: -item.quantity } }, { session });
              assert(stock.modifiedCount === 1, `Embedding benchmark out of stock: ${item.productId}`);
            }
            await payments.insertOne({ _id: id, amount: 200000, method: "COD", status: "PENDING" }, { session });
          }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority", j: true } });
          return 1;
        }, { runs, warmup: 1, meta: { dbms: "MongoDB", mode: embedded ? "embedded_items_transaction" : "normalized_items_transaction" } }));
      } finally { await session.endSession(); }
      const orderCount = await orders.countDocuments({ total: 200000 });
      const paymentCount = await payments.countDocuments({ amount: 200000 });
      const itemCount = await items.countDocuments();
      const stocks = await products.find({}).sort({ _id: 1 }).toArray();
      assert(orderCount === runs + 1 && paymentCount === runs + 1, "Embedding benchmark order/payment counts differ");
      assert(stocks.length === 2 && stocks[0].stock === 9 && stocks[1].stock === 18, "Embedding benchmark stock mismatch");
      if (embedded) {
        const aggregate = await orders.aggregate([{ $group: { _id: null, itemCount: { $sum: { $size: "$items" } } } }]).toArray();
        assert(itemCount === 0 && aggregate[0].itemCount === 2 * (runs + 1), "Embedded item count mismatch");
      } else assert(itemCount === 2 * (runs + 1), "Normalized item count mismatch");
      log(`PASS embedding benchmark ${embedded ? "embedded" : "normalized"}: ${orderCount} orders, ${paymentCount} payments, ${2 * (runs + 1)} item snapshots; stocks 9 / 18 (includes one warmup).`);
    }
    // Leave collections empty; the independent durability markers are untouched.
    for (const collection of collections) await collection.deleteMany({});
    writeCsv("03-transaction", "checkout-embedding-bench.csv", records);
    fs.writeFileSync(path.join(resultsDirectory, "embedding-bench-summary.json"), JSON.stringify(records, null, 2) + "\n");
    status.status = "passed";
    status.records = records;
    return records;
  } catch (error) {
    status.status = "failed";
    status.error = error.message;
    throw error;
  } finally {
    status.finishedAt = new Date().toISOString();
    fs.writeFileSync(statusFile, JSON.stringify(status, null, 2) + "\n");
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => !/^--runs=\d+$/.test(arg))) throw new Error("Usage: node topics/03-transaction/bench-embedding.mjs [--runs=1000]");
  const { runs } = parseTopicOptions("03-transaction", args);
  const [{ MongoClient }, { config }] = await Promise.all([import("mongodb"), import("../../database/seed/config.js")]);
  const client = new MongoClient(config.mongo.uri, { serverSelectionTimeoutMS: 5000 });
  let primaryFailure;
  try {
    await client.connect();
    await benchmarkEmbedding({ db: client.db(config.mongo.db), client, runs });
  } catch (error) { primaryFailure = error; throw error; }
  finally {
    try { await client.close(); }
    catch (error) {
      if (!primaryFailure) throw error;
      console.error("Embedding client cleanup also failed:", error.message);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => { console.error(`Embedding benchmark failed: ${error.message}`); process.exitCode = 1; });
