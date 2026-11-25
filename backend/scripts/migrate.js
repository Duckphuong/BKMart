// Adds checkout infrastructure to an existing DB. Never drops or reseeds business data.
import fs from "node:fs/promises";
import oracledb from "oracledb";
import { env } from "../src/config/env.js";
import { parseSql } from "../../database/sql-script.mjs";

const source = await fs.readFile(new URL("../../database/oracle/13_checkout_requests.sql", import.meta.url), "utf8");
const blocks = parseSql(source).filter((entry) => entry.sql);
let conn;
try {
  conn = await oracledb.getConnection(env.oracle);
  for (const { sql } of blocks) await conn.execute(sql);
  console.log("Migration 13_checkout_requests applied. Existing data preserved.");
} catch (err) {
  console.error("Migration failed:", err.message);
  process.exitCode = 1;
} finally { await conn?.close(); }
