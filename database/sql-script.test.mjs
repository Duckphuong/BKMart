import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseSql } from "./sql-script.mjs";

test("SQL strings keep escaped quotes, semicolons and comment-like text", () => {
  const entries = parseSql("SELECT 'it''s; -- still text' AS value FROM dual; -- ignored comment\nSELECT 2 FROM dual;\n");
  assert.deepEqual(entries, [
    { sql: "SELECT 'it''s; -- still text' AS value FROM dual" },
    { sql: "SELECT 2 FROM dual" },
  ]);
});

test("PL/SQL and q-quoted DDL remain one executable block until slash", () => {
  const block = "BEGIN\n  EXECUTE IMMEDIATE q'[CREATE TABLE demo (n NUMBER CHECK (n >= 0))]';\n  NULL;\nEND;";
  assert.deepEqual(parseSql(`\uFEFFSET DEFINE OFF\r\nWHENEVER SQLERROR EXIT FAILURE\r\n${block}\r\n/\r\nPROMPT ready\r\nEXIT\r\n`), [{ sql: block }, { prompt: "ready" }]);
});

test("the actual non-destructive checkout migration parses into its two DDL blocks", () => {
  const source = fs.readFileSync(new URL("./oracle/13_checkout_requests.sql", import.meta.url), "utf8");
  const entries = parseSql(source);
  const sql = entries.filter((entry) => entry.sql).map((entry) => entry.sql);
  assert.equal(sql.length, 2);
  assert.match(sql[0], /CREATE TABLE checkout_requests/);
  assert.match(sql[0], /items_json IS JSON/);
  assert.match(sql[1], /CREATE INDEX ix_checkout_cleanup/);
});

test("unterminated SQL, quoted string and PL/SQL block are rejected", () => {
  for (const source of ["SELECT 1 FROM dual", "SELECT 'unterminated; FROM dual;", "BEGIN NULL; END;"])
    assert.throws(() => parseSql(source), /Unterminated/);
});
