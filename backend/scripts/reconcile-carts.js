import { initOracle, closeOracle } from "../src/db/oracle.js";
import { initMongo, closeMongo } from "../src/db/mongo.js";
import { reconcileCartCleanup } from "../src/modules/orders/orders.service.js";

try {
  await initOracle();
  await initMongo();
  const result = await reconcileCartCleanup();
  console.log(JSON.stringify(result, null, 2));
  if (result.pending) process.exitCode = 1;
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally { await Promise.allSettled([closeOracle(), closeMongo()]); }
