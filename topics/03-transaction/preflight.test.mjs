import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseTopicOptions } from "../_tools/topic-options.mjs";

const launcher = new URL("../_tools/run-topic.mjs", import.meta.url);
const statusFile = new URL("./results/run-status.json", import.meta.url);
const launch = (...args) => spawnSync(process.execPath, [fileURLToPath(launcher), ...args], { encoding: "utf8", windowsHide: true });

test("invalid benchmark counts fail preflight", () => {
  for (const value of ["0", "100001", "999999999999999999999999999999999999999"])
    assert.throws(() => parseTopicOptions("03-transaction", [`--runs=${value}`]), /--runs/);
});

test("unknown, empty and duplicate options are rejected", () => {
  for (const options of [["--unknown"], ["--file="], ["--only=other"], ["--only=oracle", "--only=mongo"], ["--cleanup", "--cleanup"]])
    assert.throws(() => parseTopicOptions("03-transaction", options));
});

test("legacy topics cannot silently execute a request for --check or --runs", () => {
  assert.throws(() => parseTopicOptions("02-indexing", ["--check"]), /Unsupported option/);
  assert.throws(() => parseTopicOptions("02-indexing", ["--runs=1000"]), /Unsupported option/);
  assert.deepEqual(parseTopicOptions("02-indexing", ["--only=mongo", "--file=01", "--cleanup"]), {
    only: "mongo", filter: "01", cleanup: true, checkOnly: false, runs: 1000,
  });
});

test("invalid full-topic CLI does not overwrite existing successful evidence", () => {
  const before = fs.existsSync(statusFile) ? fs.readFileSync(statusFile, "utf8") : null;
  const result = launch("03-transaction", "--runs=0");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /--runs/);
  assert.doesNotMatch(result.stdout, /Running 03-transaction/);
  const after = fs.existsSync(statusFile) ? fs.readFileSync(statusFile, "utf8") : null;
  assert.equal(after, before);
});

test("legacy --check fails without starting Docker or creating results", () => {
  const result = launch("02-indexing", "--check");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Unsupported option/);
  assert.doesNotMatch(result.stdout, /Running 02-indexing/);
});

test("Topic03 --check succeeds without a database connection", () => {
  const result = launch("03-transaction", "--check");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /No database connections or changes were made/);
});
