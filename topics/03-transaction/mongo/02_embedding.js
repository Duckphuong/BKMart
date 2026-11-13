// Embedding makes this one order aggregate atomic, not global inventory updates.
module.exports = async function run({ db, log, assert }) {
  const orders = db.collection("exp_t03_embedded_orders");
  await orders.deleteMany({});
  await orders.insertOne({
    _id: 1, buyerId: 1, status: "PENDING", total: 300000,
    items: [{ productId: 1, quantity: 2, unitPrice: 100000 }, { productId: 2, quantity: 1, unitPrice: 100000 }],
    payment: { method: "COD", amount: 300000, status: "PENDING" },
  }, { writeConcern: { w: "majority" } });
  await orders.updateOne({ _id: 1, status: "PENDING" }, { $set: { status: "CONFIRMED", "payment.status": "PENDING" } });
  const order = await orders.findOne({ _id: 1 });
  assert(order.items.length === 2 && order.payment.amount === order.total && order.status === "CONFIRMED", "Embedded aggregate was not written correctly");
  log("EMBEDDED ORDER", order);
  log("PASS: items/payment are in one atomic document. Inventory in other documents still requires transaction or a separate reservation protocol.");
};
