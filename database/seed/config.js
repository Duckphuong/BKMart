import { fileURLToPath } from "node:url";
import path from "node:path";
import dotenv from "dotenv";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(root, ".env") });

export const config = {
  oracle: {
    user: process.env.ORACLE_USER || "bkmart",
    password: process.env.ORACLE_PASSWORD || "bkmart123",
    connectString: process.env.ORACLE_CONNECT_STRING || "localhost:1521/FREEPDB1",
  },
  mongo: {
    uri: process.env.MONGO_URI || "mongodb://localhost:27017/?replicaSet=rs0",
    db: process.env.MONGO_DB || "bkmart",
  },
  // SEED_SCALE=2 -> gấp đôi số shop/sản phẩm/đơn hàng (dữ liệu benchmark lớn do TV2 làm riêng)
  scale: Number(process.env.SEED_SCALE || 1),
};
