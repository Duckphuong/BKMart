// w:1 and majority specify acknowledgment; neither provides cross-DB atomicity.
module.exports = async function run({ db, log, assert }) {
  const markers = db.collection("exp_t03_durability");
  const hello = await db.admin().command({ hello: 1 });
  assert(Boolean(hello.setName), "MongoDB must run as a replica set for Topic 03");
  log("TOPOLOGY", { replicaSet: hello.setName, members: hello.hosts?.length });
  for (const [marker, writeConcern] of [
    ["W1_BEFORE_KILL", { w: 1, j: false }],
    ["MAJORITY_BEFORE_KILL", { w: "majority", j: true }],
  ]) {
    const result = await markers.updateOne({ _id: marker }, { $set: { createdAt: new Date(), writeConcern } }, { upsert: true, writeConcern });
    assert(result.acknowledged, `Write was not acknowledged: ${marker}`);
    log("ACKNOWLEDGED", { marker, writeConcern });
  }
  log("Single-node replica set: majority = 1 node; this is not high availability. A crash experiment cannot promise loss for w:1, even with j:false.");
};
