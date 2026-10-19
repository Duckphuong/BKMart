// Chạy toàn bộ script thí nghiệm của 1 topic và lưu output vào results/ (dùng chung cho cả nhóm).
//
//   npm run topic -- 01-storage                 chạy oracle/*.sql rồi mongo/*.js theo thứ tự tên file
//   npm run topic -- 01-storage --only=mongo     chỉ chạy phía MongoDB
//   npm run topic -- 01-storage --file=02        chỉ chạy các file có tên chứa "02"
//   npm run topic -- 01-storage --cleanup        chạy cả 99_cleanup.* ở cuối (mặc định bỏ qua)
//
// Quy ước trong script:
//   - File .sql chạy bằng user bkmart. Dòng "-- @run-as: system" hoặc "-- @run-as: sysdba" ở đầu file để đổi user.
//   - File .sh chạy bằng bash BÊN TRONG container (thêm "# @container: mongo" nếu là container Mongo; mặc định oracle).
//   - File .js chạy bằng mongosh trên database bkmart.
//   - Tên file bắt đầu bằng 99_ là dọn dẹp, chỉ chạy khi có --cleanup.
// Output: topics/<topic>/results/<oracle|mongo>-<tên file>.txt (ghi đè mỗi lần chạy).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const topic = args.find((a) => !a.startsWith("--"));
const opt = (name) => args.find((a) => a.startsWith(`--${name}`))?.split("=")[1] ?? (args.includes(`--${name}`) ? true : undefined);

if (!topic || !fs.existsSync(path.join(root, topic))) {
  console.error(`Dùng: npm run topic -- <thư mục topic>\nCó: ${fs.readdirSync(root).filter((d) => /^\d\d-/.test(d)).join(", ")}`);
  process.exit(1);
}

const env = { ORACLE_USER: "bkmart", ORACLE_PASSWORD: "bkmart123", ORACLE_SYS_PASSWORD: "BkSys#2026", ...process.env };
const resultsDir = path.join(root, topic, "results");
fs.mkdirSync(resultsDir, { recursive: true });

function commandFor(side, file, firstLines) {
  const inContainer = `/opt/bkmart/topics/${topic}/${side}/${file}`;
  if (file.endsWith(".js")) return ["docker", ["exec", "-i", "bkmart-mongo", "mongosh", "bkmart", "--quiet", inContainer]];
  if (file.endsWith(".sh")) {
    const container = /@container:\s*mongo/.test(firstLines) ? "bkmart-mongo" : "bkmart-oracle";
    return ["docker", ["exec", "-i", container, "bash", inContainer]];
  }
  const runAs = (firstLines.match(/@run-as:\s*(\w+)/) || [])[1] || "bkmart";
  const login = runAs === "sysdba" ? "/ as sysdba"
    : runAs === "system" ? `system/${env.ORACLE_SYS_PASSWORD}@FREEPDB1`
    : `${env.ORACLE_USER}/${env.ORACLE_PASSWORD}@FREEPDB1`;
  return ["docker", ["exec", "-i", "bkmart-oracle", "sqlplus", "-s", login], `@${inContainer}\nEXIT\n`];
}

let failed = 0;
for (const side of ["oracle", "mongo"]) {
  if (opt("only") && opt("only") !== side) continue;
  const dir = path.join(root, topic, side);
  if (!fs.existsSync(dir)) continue;
  const files = fs.readdirSync(dir).filter((f) => /\.(sql|js|sh)$/.test(f)).sort()
    .filter((f) => (opt("cleanup") ? true : !f.startsWith("99_")))
    .filter((f) => (opt("file") ? f.includes(opt("file")) : true));
  for (const file of files) {
    const firstLines = fs.readFileSync(path.join(dir, file), "utf8").split("\n").slice(0, 25).join("\n");
    const [cmd, cmdArgs, input] = commandFor(side, file, firstLines);
    process.stdout.write(`[${side}] ${file} ... `);
    const t = Date.now();
    const r = spawnSync(cmd, cmdArgs, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
    const out = `# ${topic}/${side}/${file} — chạy lúc ${new Date().toLocaleString("vi-VN")} (${Date.now() - t} ms)\n\n` + (r.stdout || "") + (r.stderr ? `\n--- stderr ---\n${r.stderr}` : "");
    fs.writeFileSync(path.join(resultsDir, `${side}-${file.replace(/\.(sql|js|sh)$/, "")}.txt`), out.replace(/\n{3,}/g, "\n\n"));
    const hasError = r.status !== 0 || /\bTypeError|MongoServerError|SP2-\d+/.test(r.stdout || "");
    if (hasError) failed++;
    console.log(`${((Date.now() - t) / 1000).toFixed(1)}s${hasError ? "  <-- kiểm tra lại output" : ""}`);
  }
}
console.log(`\nKết quả đã lưu ở topics/${topic}/results/`);
process.exit(failed ? 1 : 0);
