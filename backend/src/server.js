import { env } from "./config/env.js";
import { initOracle, closeOracle } from "./db/oracle.js";
import { initMongo, closeMongo } from "./db/mongo.js";
import { createApp } from "./app.js";
import { startCartCleanupWorker } from "./modules/orders/cart-cleanup.worker.js";

async function main() {
  await initOracle();
  console.log(`[oracle] pool sẵn sàng (${env.oracle.connectString}, poolMax=${env.oracle.poolMax})`);
  await initMongo();
  console.log(`[mongo] đã kết nối (${env.mongo.db})`);

  const server = createApp().listen(env.port, () =>
    console.log(`BKMart API chạy tại http://localhost:${env.port}/api`)
  );

  const stopCartCleanup = startCartCleanupWorker();

  // Tắt êm: đóng HTTP rồi đóng pool, tránh để lại session treo trên Oracle
  const shutdown = async (signal) => {
    console.log(`\n${signal}: đang tắt ...`);
    await new Promise((resolve) => server.close(resolve));
    await stopCartCleanup();
    await Promise.allSettled([closeOracle(), closeMongo()]);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Không khởi động được API. Đã chạy `docker compose up -d` chưa?\n", err.message);
  process.exit(1);
});
