// Tạo lại schema trên cả 2 DB bằng cách chạy script bên trong container.
// Dùng: npm run db:schema   (ở thư mục gốc)
// CẢNH BÁO: xóa toàn bộ bảng Oracle hiện có của user bkmart.
import { execFileSync } from "node:child_process";
import { config } from "./config.js";

const { user, password } = config.oracle;
const ORACLE_FILES = ["00_drop_all", "01_schema", "02_base_indexes", "12_search_indexes", "13_checkout_requests"];
const MONGO_FILES = ["01_collections", "02_search_indexes"];

function run(args, input) {
  execFileSync("docker", args, { input, stdio: ["pipe", "inherit", "inherit"] });
}

for (const f of ORACLE_FILES) {
  console.log(`\n[oracle] ${f}.sql`);
  run(["exec", "-i", "bkmart-oracle", "sqlplus", "-s", `${user}/${password}@FREEPDB1`],
      `@/opt/bkmart/oracle/${f}.sql\nexit\n`);
}
for (const f of MONGO_FILES) {
  console.log(`\n[mongo] ${f}.js`);
  run(["exec", "-i", "bkmart-mongo", "mongosh", config.mongo.db, "--quiet", `/opt/bkmart/mongo/${f}.js`]);
}
console.log("\nSchema OK.");
