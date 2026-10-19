import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// .env đặt ở thư mục gốc repo, dùng chung với docker-compose và script seed
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
dotenv.config({ path: path.join(root, ".env") });

export const env = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "dev-secret-doi-truoc-khi-demo",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  oracle: {
    user: process.env.ORACLE_USER || "bkmart",
    password: process.env.ORACLE_PASSWORD || "bkmart123",
    connectString: process.env.ORACLE_CONNECT_STRING || "localhost:1521/FREEPDB1",
    // Mặc định của oracledb là 4. TV4 (concurrency) cần tăng để test nhiều request đồng thời.
    poolMin: Number(process.env.ORACLE_POOL_MIN || 2),
    poolMax: Number(process.env.ORACLE_POOL_MAX || 10),
  },
  mongo: {
    uri: process.env.MONGO_URI || "mongodb://localhost:27017/?replicaSet=rs0",
    db: process.env.MONGO_DB || "bkmart",
  },
  logSql: process.env.LOG_SQL === "1",
};
