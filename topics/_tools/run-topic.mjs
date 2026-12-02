// Shared topic launcher. Topic 03 uses drivers directly; legacy topics keep Docker execution.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { parseTopicOptions } from "./topic-options.mjs";

const topicsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const topic = process.argv[2];
const args = process.argv.slice(3);

async function main() {
  if (!topic || !/^\d{2}-[a-z0-9-]+$/.test(topic)) throw new Error("Usage: npm run topic -- 03-transaction [--only=oracle|mongo] [--file=01] [--cleanup]");
  const { only, filter, cleanup } = parseTopicOptions(topic, args);
  const directory = path.join(topicsRoot, topic);
  if (!fs.existsSync(directory)) throw new Error(`Topic not found: ${topic}`);
  if (topic === "03-transaction") {
    const { run } = await import(pathToFileURL(path.join(directory, "run.mjs")));
    await run({ args });
    return;
  }
  const { config } = await import("../../database/seed/config.js");
  const results = path.join(directory, "results");
  fs.mkdirSync(results, { recursive: true });
  let count = 0;
  for (const side of only ? [only] : ["oracle", "mongo"]) {
    const scripts = path.join(directory, side);
    if (!fs.existsSync(scripts)) continue;
    for (const file of fs.readdirSync(scripts).sort()) {
      if (!/\.(sql|js|sh)$/.test(file) || !file.includes(filter) || (/^99/.test(file) !== cleanup)) continue;
      const source = fs.readFileSync(path.join(scripts, file), "utf8");
      let command, input;
      const container = /@container:\s*mongo/.test(source) ? "bkmart-mongo" : side === "oracle" ? "bkmart-oracle" : "bkmart-mongo";
      const mountedPath = `/opt/bkmart/topics/${topic}/${side}/${file}`;
      if (file.endsWith(".sql")) {
        const runAs = source.match(/@run-as:\s*(system|sysdba)/)?.[1];
        const user = runAs === "sysdba" ? "sys" : runAs === "system" ? "system" : config.oracle.user;
        const password = runAs ? process.env.ORACLE_SYS_PASSWORD || "BkSys#2026" : config.oracle.password;
        const service = config.oracle.connectString.split("/").at(-1);
        // Send credentials through stdin; never echo command text or credentials to the log.
        input = `SET ECHO OFF\nWHENEVER SQLERROR EXIT SQL.SQLCODE\nWHENEVER OSERROR EXIT FAILURE\nCONNECT ${user}/"${password.replaceAll('"', '""')}"@${service}${runAs === "sysdba" ? " AS SYSDBA" : ""}\n@${mountedPath}\nEXIT\n`;
        command = ["exec", "-i", container, "sqlplus", "-s", "/nolog"];
      } else if (file.endsWith(".js")) command = ["exec", "-i", container, "mongosh", config.mongo.db, "--quiet", "--file", mountedPath];
      else command = ["exec", "-i", container, "bash", mountedPath];
      console.log(`Running ${topic}/${side}/${file}`);
      let log = "";
      // Script có thể khai báo lỗi CỐ Ý gây ra để minh họa, vd: -- @expect-errors: ORA-01722, ORA-02290
      const expected = (source.match(/@expect-errors:\s*([^\r\n]+)/)?.[1] || "").match(/(?:ORA|SP2)-\d+/g) || [];
      try { await execute(command, input, (chunk) => { log += chunk; }, file.endsWith(".sql"), expected); }
      finally { fs.writeFileSync(path.join(results, `${side}-${file.replace(/\.[^.]+$/, "")}.txt`), log); }
      count++;
    }
  }
  if (!count) throw new Error("No scripts matched the requested topic/filter");
}

function execute(args, input, onOutput, scanOracleErrors, expectedErrors = []) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let log = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { const value = chunk.toString(); log += value; onOutput(value); process.stdout.write(value); });
    child.on("error", reject);
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      const oracleError = scanOracleErrors && [...log.matchAll(/^((?:ORA-\d{5}|SP2-\d{4})):/gm)].some((m) => !expectedErrors.includes(m[1]));
      if (code === 0 && !oracleError) resolve();
      else reject(new Error(`Topic script failed (exit ${code}); see saved result log`));
    });
    child.stdin.end(input || "");
  });
}

main().catch((error) => { console.error(`Topic failed: ${error.message}`); process.exitCode = 1; });
