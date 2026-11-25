// Kết nối MongoDB (replica set rs0 -> dùng được multi-document transaction).
//
//   col("reviews")                         -> collection
//   withMongoTransaction(async (session) => { await col("x").insertOne(doc, { session }); ... })
//       -> commit nếu hàm chạy xong, abort nếu lỗi; driver tự retry khi gặp TransientTransactionError.
//
// Không đưa thẳng object từ request vào filter (tránh NoSQL injection, vd { "$gt": "" }):
// luôn lấy từng trường đã được validate.
import { MongoClient } from "mongodb";
import { env } from "../config/env.js";

let client;
let db;

export async function initMongo() {
  client = new MongoClient(env.mongo.uri, { maxPoolSize: 20, ...env.mongo.connectionOptions });
  await client.connect();
  db = client.db(env.mongo.db);
  await db.command({ ping: 1 });
  return db;
}

export async function closeMongo() {
  if (client) await client.close();
}

export const getMongoClient = () => client;
export const getDb = () => db;
export const col = (name) => db.collection(name);

export async function withMongoTransaction(fn, options = {}) {
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, ...options }
    );
    return result;
  } finally {
    await session.endSession();
  }
}
