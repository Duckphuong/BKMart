// Read-only verifier: never call setup here, since it resets the experiment tables.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import oracledb from "oracledb";
import { MongoClient } from "mongodb";
import { config } from "../../database/seed/config.js";

const side = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7);
if (side && !["oracle", "mongo"].includes(side)) throw new Error("--only must be oracle or mongo");
const lines = [];
const record = (value) => { const line = JSON.stringify(value); lines.push(line); console.log(line); };
if (!side || side === "oracle") {
  const connection = await oracledb.getConnection(config.oracle);
  try {
    const result = await connection.execute("SELECT marker, created_at FROM exp_t03_durability WHERE marker='COMMITTED_BEFORE_KILL'", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    if (result.rows.length !== 1) throw new Error("Oracle committed marker is missing after restart");
    record({ dbms: "Oracle", assertion: "committed marker survives", row: result.rows[0] });
    const uncommitted = await connection.execute("SELECT COUNT(*) count FROM exp_t03_durability WHERE marker='UNCOMMITTED_BEFORE_KILL'", {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
    if (uncommitted.rows[0].COUNT !== 0) throw new Error("The uncommitted marker was unexpectedly persisted");
    record({ dbms: "Oracle", assertion: "uncommitted marker is absent", count: uncommitted.rows[0].COUNT });
  } finally { await connection.close(); }
}
if (!side || side === "mongo") {
  const client = new MongoClient(config.mongo.uri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const markers = client.db(config.mongo.db).collection("exp_t03_durability");
    const majority = await markers.findOne({ _id: "MAJORITY_BEFORE_KILL" });
    if (!majority) throw new Error("Mongo majority+j marker is missing after restart");
    record({ dbms: "MongoDB", assertion: "majority+j marker survives", row: majority });
    record({ dbms: "MongoDB", observationOnly: "w:1+j:false may survive or may be lost", row: await markers.findOne({ _id: "W1_BEFORE_KILL" }) });
  } finally { await client.close(); }
}
const results = path.join(path.dirname(fileURLToPath(import.meta.url)), "results");
fs.mkdirSync(results, { recursive: true });
fs.writeFileSync(path.join(results, "durability-after-restart.txt"), lines.join("\n") + "\n");
