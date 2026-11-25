import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { benchmark } from "./bench.mjs";
import { benchmarkEmbedding } from "./bench-embedding.mjs";
import { Script } from "node:vm";
import { parseSql } from "../../database/sql-script.mjs";
import { parseTopicOptions } from "../_tools/topic-options.mjs";
export { parseSql } from "../../database/sql-script.mjs";

const directory = path.dirname(fileURLToPath(import.meta.url));
const resultDirectory = path.join(directory, "results");
const assert = (condition, message) => { if (!condition) throw new Error(message); };

function selectScripts(side, { filter, cleanup }) {
  return fs.readdirSync(path.join(directory, side)).sort().filter((name) =>
    name.endsWith(side === "oracle" ? ".sql" : ".js") && name.includes(filter) && (/^99/.test(name) === cleanup));
}

async function drainDbmsOutput(connection, log, oracledb) {
  while (true) {
    const result = await connection.execute("BEGIN DBMS_OUTPUT.GET_LINE(:line, :status); END;", {
      line: { dir: oracledb.BIND_OUT, type: oracledb.STRING, maxSize: 32767 },
      status: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER },
    });
    if (result.outBinds.status !== 0) break;
    log(result.outBinds.line || "");
  }
}

export async function run({ args = [] } = {}) {
  const { only, filter, cleanup, checkOnly, runs } = parseTopicOptions("03-transaction", args);
  const sides = only ? [only] : ["oracle", "mongo"];
  const selections = sides.map((side) => ({ side, scripts: selectScripts(side, { filter, cleanup }) }));
  assert(selections.some(({ scripts }) => scripts.length), "No Topic 03 scripts matched");
  if (checkOnly) {
    for (const { side, scripts } of selections) for (const file of scripts) {
      if (side === "oracle") parseSql(fs.readFileSync(path.join(directory, side, file), "utf8"));
      // Compile CommonJS without evaluating top-level code or importing dependencies.
      else new Script(fs.readFileSync(path.join(directory, side, file), "utf8"), { filename: file });
      console.log(`CHECK ${side}/${file}`);
    }
    console.log("Static checks passed. No database connections or changes were made.");
    return;
  }
  fs.mkdirSync(resultDirectory, { recursive: true });
  const startedAt = new Date().toISOString();
  let oracle, client;
  const completed = [];
  const summary = { startedAt, only: only || "both", filter, cleanup, status: "running", completed };
  const statusPath = path.join(resultDirectory, "run-status.json");
  fs.writeFileSync(statusPath, JSON.stringify(summary, null, 2) + "\n");
  try {
    const [{ default: oracledb }, { MongoClient }, { config }] = await Promise.all([
      import("oracledb"), import("mongodb"), import("../../database/seed/config.js"),
    ]);
    for (const { side, scripts } of selections) {
      if (!scripts.length) continue;
      if (side === "oracle") {
        oracle = await oracledb.getConnection(config.oracle);
        await oracle.execute("BEGIN DBMS_OUTPUT.ENABLE(NULL); END;");
      } else {
        client = new MongoClient(config.mongo.uri, { serverSelectionTimeoutMS: 5000 });
        await client.connect();
        await client.db(config.mongo.db).command({ ping: 1 });
      }
      for (const file of scripts) {
        console.log(`Running 03-transaction/${side}/${file}`);
        const lines = [];
        const log = (...values) => {
          const line = values.map((value) => typeof value === "string" ? value : JSON.stringify(value)).join(" ");
          lines.push(line); console.log(line);
        };
        try {
          if (side === "oracle") {
            for (const statement of parseSql(fs.readFileSync(path.join(directory, side, file), "utf8"))) {
              if (statement.prompt !== undefined) log(statement.prompt);
              else {
                const result = await oracle.execute(statement.sql, {}, { autoCommit: false, outFormat: oracledb.OUT_FORMAT_OBJECT });
                if (result.rows) for (const row of result.rows) log(row);
                await drainDbmsOutput(oracle, log, oracledb);
              }
            }
            // Scripts specify commits explicitly. No accidental commit on successful SELECT.
            await oracle.rollback();
          } else {
            const module = await import(pathToFileURL(path.join(directory, side, file)));
            await module.default({ db: client.db(config.mongo.db), client, log, assert });
          }
          completed.push(`${side}/${file}`);
        } catch (error) { log(`FAIL: ${error.message}`); throw error; }
        finally { fs.writeFileSync(path.join(resultDirectory, `${side}-${file.replace(/\.[^.]+$/, "")}.txt`), lines.join("\n") + "\n"); }
      }
    }
    // A file filter is a focused experiment; the complete command additionally benchmarks.
    if (!cleanup && !filter) {
      summary.benchmark = await benchmark({
        oracle, mongo: client ? { client, db: client.db(config.mongo.db) } : undefined,
        runs, assert, log: console.log,
      });
      fs.writeFileSync(path.join(resultDirectory, "benchmark-summary.json"), JSON.stringify(summary.benchmark, null, 2) + "\n");
      completed.push(`benchmark:${runs}`);
      if (client) {
        summary.embeddingBenchmark = await benchmarkEmbedding({ client, db: client.db(config.mongo.db), runs });
        completed.push(`embedding-benchmark:${runs}`);
      }
    }
    summary.status = "passed";
  } catch (error) {
    summary.status = "failed";
    summary.error = error.message;
    throw error;
  } finally {
    const closings = await Promise.allSettled([oracle, client].filter(Boolean).map(async (database) => database.close()));
    const closeErrors = closings.filter((result) => result.status === "rejected").map((result) => result.reason);
    if (closeErrors.length) {
      summary.status = "failed";
      summary.cleanupErrors = closeErrors.map((error) => error.message);
    }
    summary.finishedAt = new Date().toISOString();
    fs.writeFileSync(statusPath, JSON.stringify(summary, null, 2) + "\n");
    if (closeErrors.length && !summary.error) throw new AggregateError(closeErrors, "Failed to close topic database connections");
  }
}
