// Node MongoDB driver experiment, invoked by ../run.mjs (not a mongosh script).
module.exports = async function run({ db, client, log, assert }) {
  const products = db.collection("exp_t03_products");
  const orders = db.collection("exp_t03_orders");
  const payments = db.collection("exp_t03_payments");
  for (const collection of [products, orders, payments]) await collection.deleteMany({});
  await products.insertMany([{ _id: 1, stock: 10 }, { _id: 2, stock: 0 }]);
  const snapshot = async (label) => log(label, {
    orders: await orders.countDocuments(), payments: await payments.countDocuments(),
    stockA: (await products.findOne({ _id: 1 })).stock,
  });
  const fail = () => { const error = new Error("OUT_OF_STOCK: demo product B"); error.expectedStockFailure = true; throw error; };
  await snapshot("BEFORE");
  // Wrong: three documents are independently committed before the final operation fails.
  try {
    await orders.insertOne({ _id: 101, items: [{ productId: 1, quantity: 1 }], total: 100000 });
    await products.updateOne({ _id: 1, stock: { $gte: 1 } }, { $inc: { stock: -1 } });
    if (!(await products.updateOne({ _id: 2, stock: { $gte: 1 } }, { $inc: { stock: -1 } })).modifiedCount) fail();
    await payments.insertOne({ _id: 101, amount: 100000 });
  } catch (error) { if (!error.expectedStockFailure) throw error; log(error.message); }
  await snapshot("AFTER WITHOUT TRANSACTION");
  assert(await orders.countDocuments() === 1, "Expected leftover order");
  assert(await payments.countDocuments() === 0, "Payment must be missing");
  assert((await products.findOne({ _id: 1 })).stock === 9, "Expected partial stock deduction");
  await orders.deleteMany({});
  await products.updateOne({ _id: 1 }, { $set: { stock: 10 } });
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      await orders.insertOne({ _id: 102, items: [{ productId: 1, quantity: 1 }], total: 100000 }, { session });
      await products.updateOne({ _id: 1, stock: { $gte: 1 } }, { $inc: { stock: -1 } }, { session });
      if (!(await products.updateOne({ _id: 2, stock: { $gte: 1 } }, { $inc: { stock: -1 } }, { session })).modifiedCount) fail();
      await payments.insertOne({ _id: 102, amount: 100000 }, { session });
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
  } catch (error) { if (!error.expectedStockFailure) throw error; log(error.message); }
  finally { await session.endSession(); }
  await snapshot("AFTER WITH TRANSACTION");
  assert(await orders.countDocuments() === 0 && await payments.countDocuments() === 0, "Aborted transaction must leave no order/payment");
  assert((await products.findOne({ _id: 1 })).stock === 10, "Aborted transaction must restore stock");
  log("PASS: Mongo withTransaction atomicity");
};
