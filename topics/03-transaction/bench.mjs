import { runBench, writeCsv } from "../_tools/bench.mjs";

export async function benchmark({ oracle, mongo, runs = 1000, log, assert }) {
  if (!Number.isInteger(runs) || runs < 1 || runs > 100000) throw new Error("--runs must be an integer from 1 to 100000");
  const records = [];
  if (oracle) {
    const { default: oracledb } = await import("oracledb");
    const reset = async (stock = runs + 10) => {
      for (const table of ["exp_t03_payments", "exp_t03_items", "exp_t03_orders"]) await oracle.execute(`DELETE FROM ${table}`);
      await oracle.execute("UPDATE exp_t03_products SET stock=:stock WHERE product_id=1", { stock });
      await oracle.commit();
    };
    for (const transaction of [false, true]) {
      await reset();
      let id = 10000;
      records.push(await runBench(`[Oracle] checkout ${transaction ? "transaction" : "autocommit"}`, async () => {
        const orderId = ++id;
        const options = { autoCommit: !transaction };
        try {
          await oracle.execute("INSERT INTO exp_t03_orders VALUES (:id, 100000, NULL)", { id: orderId }, options);
          const result = await oracle.execute("UPDATE exp_t03_products SET stock=stock-1 WHERE product_id=1 AND stock>=1", {}, options);
          assert(result.rowsAffected === 1, "Oracle benchmark out of stock");
          await oracle.execute("INSERT INTO exp_t03_items VALUES (:id, 1, 1)", { id: orderId }, options);
          await oracle.execute("INSERT INTO exp_t03_payments VALUES (:id, 100000)", { id: orderId }, options);
          if (transaction) await oracle.commit();
        } catch (error) { await oracle.rollback(); throw error; }
        return 1;
      }, { runs, warmup: 1, meta: { dbms: "Oracle", mode: transaction ? "transaction" : "autocommit" } }));
      const result = await oracle.execute("SELECT (SELECT COUNT(*) FROM exp_t03_orders) orders, (SELECT COUNT(*) FROM exp_t03_items) items, (SELECT COUNT(*) FROM exp_t03_payments) payments, (SELECT stock FROM exp_t03_products WHERE product_id=1) stock FROM dual", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
      const row = result.rows[0];
      assert(row.ORDERS === runs + 1 && row.ITEMS === runs + 1 && row.PAYMENTS === runs + 1 && row.STOCK === 9, "Oracle benchmark consistency failed");
    }
    // Leave useful zero-row state after the measurement, without disturbing durability markers.
    await reset(10);
  }
  if (mongo) {
    const { db, client } = mongo;
    const products = db.collection("exp_t03_bench_products");
    const orders = db.collection("exp_t03_bench_orders");
    const payments = db.collection("exp_t03_bench_payments");
    // Create collections before transaction; use identical majority acknowledgment in both modes.
    for (const collection of [products, orders, payments]) await collection.updateOne({ _id: "setup" }, { $set: { setup: true } }, { upsert: true, writeConcern: { w: "majority" } });
    for (const transaction of [false, true]) {
      for (const collection of [products, orders, payments]) await collection.deleteMany({});
      await products.insertOne({ _id: 1, stock: runs + 10 });
      const session = client.startSession();
      let id = 10000;
      try {
        records.push(await runBench(`[Mongo] checkout ${transaction ? "transaction" : "separate writes"}`, async () => {
          const orderId = ++id;
          const perform = async (options) => {
            await orders.insertOne({ _id: orderId, items: [{ productId: 1, quantity: 1, unitPrice: 100000 }], total: 100000 }, options);
            assert((await products.updateOne({ _id: 1, stock: { $gte: 1 } }, { $inc: { stock: -1 } }, options)).modifiedCount === 1, "Mongo benchmark out of stock");
            await payments.insertOne({ _id: orderId, amount: 100000 }, options);
          };
          if (transaction) await session.withTransaction(() => perform({ session }), { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
          else await perform({ writeConcern: { w: "majority" } });
          return 1;
        }, { runs, warmup: 1, meta: { dbms: "MongoDB", mode: transaction ? "transaction" : "separate_writes" } }));
      } finally { await session.endSession(); }
      assert(await orders.countDocuments() === runs + 1 && await payments.countDocuments() === runs + 1 && (await products.findOne({ _id: 1 })).stock === 9, "Mongo benchmark consistency failed");
    }
    for (const collection of [products, orders, payments]) await collection.deleteMany({});
  }
  if (records.length) {
    writeCsv("03-transaction", "checkout-bench.csv", records);
    log("Benchmark complete: one warmup plus measured runs per case; no HTTP/UI time included.");
  }
  return records;
}
