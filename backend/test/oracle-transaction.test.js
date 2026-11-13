import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import oracledb from "oracledb";
import { initOracle, exec, query, withTransaction } from "../src/db/oracle.js";
import { HttpError } from "../src/utils/http-error.js";

// Run the real connection helpers with an in-memory driver. No database is used.
let state, conn;
beforeEach(async () => {
  state = { events: [], logs: [], executeResult: { rows: [{ ORDER_ID: 123 }] } };
  conn = {
    async execute(sql, binds, options) {
      state.events.push("execute");
      state.execution = { sql, binds, options };
      if (state.executeError) throw state.executeError;
      return state.executeResult;
    },
    async commit() {
      state.events.push("commit");
      if (state.commitError) throw state.commitError;
    },
    async rollback() {
      state.events.push("rollback");
      if (state.rollbackError) throw state.rollbackError;
    },
    async close() {
      state.events.push("release");
      if (state.releaseError) throw state.releaseError;
    },
  };
  mock.method(oracledb, "createPool", async () => ({
    async getConnection() { state.events.push("acquire"); return conn; },
  }));
  mock.method(console, "error", (...parts) => { state.logs.push(parts); });
  await initOracle();
  state.events = []; // Ignore the initialization connection check.
});
afterEach(() => { mock.restoreAll(); });

test("transaction keeps the original stock error when rollback and release both fail", async () => {
  const primary = HttpError.conflict("Product A is out of stock", { productId: 17, stock: 0 });
  state.rollbackError = new Error("rollback connection lost");
  state.releaseError = new Error("release connection lost");
  await assert.rejects(withTransaction(async () => { throw primary; }), (err) => {
    assert.equal(err, primary);
    assert.equal(err.details.productId, 17);
    return true;
  });
  assert.deepEqual(state.events, ["acquire", "rollback", "release"]);
  assert.equal(state.logs.length, 2);
  assert.ok(state.logs.some((entry) => entry.includes(state.rollbackError)));
  assert.ok(state.logs.some((entry) => entry.includes(state.releaseError)));
});

test("a failed commit is still rejected with the original error and rollback is attempted", async () => {
  state.commitError = new Error("commit acknowledgment lost; outcome is unknown");
  await assert.rejects(withTransaction(async () => ({ orderId: 123 })), (err) => err === state.commitError);
  assert.deepEqual(state.events, ["acquire", "commit", "rollback", "release"]);
  assert.equal(state.logs.length, 0);
});

test("a known committed result survives a release-only failure, which is logged", async () => {
  const result = { orderId: 123 };
  state.releaseError = new Error("release after commit failed");
  assert.equal(await withTransaction(async () => result), result);
  assert.deepEqual(state.events, ["acquire", "commit", "release"]);
  assert.equal(state.logs.length, 1);
  assert.ok(state.logs[0].includes(state.releaseError));
});

test("normal transaction uses one connection, commits once and releases once", async () => {
  const result = await withTransaction(async (transactionConn) => {
    assert.equal(transactionConn, conn);
    return exec(transactionConn, "SELECT order_id FROM orders WHERE order_id = :id", { id: 123 });
  });
  assert.deepEqual(result.rows, [{ orderId: 123 }]);
  assert.deepEqual(state.events, ["acquire", "execute", "commit", "release"]);
  assert.equal(state.logs.length, 0);
});

test("query keeps its SQL error when release also fails", async () => {
  state.executeError = new Error("original SQL error");
  state.releaseError = new Error("secondary release failure");
  await assert.rejects(query("SELECT invalid_column FROM orders"), (err) => err === state.executeError);
  assert.deepEqual(state.events, ["acquire", "execute", "release"]);
  assert.equal(state.logs.length, 1);
  assert.ok(state.logs[0].includes(state.releaseError));
});

test("successful autocommit query preserves its result if releasing fails", async () => {
  state.releaseError = new Error("release after autocommit failed");
  assert.deepEqual(await query("SELECT order_id FROM orders"), [{ orderId: 123 }]);
  assert.equal(state.execution.options.autoCommit, true);
  assert.deepEqual(state.events, ["acquire", "execute", "release"]);
  assert.equal(state.logs.length, 1);
  assert.ok(state.logs[0].includes(state.releaseError));
});
