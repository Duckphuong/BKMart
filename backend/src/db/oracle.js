// Kết nối Oracle qua connection pool (oracledb Thin mode: không cần cài Oracle Client).
//
// 3 hàm dùng trong repository:
//   query(sql, binds)              -> mảng dòng (key camelCase). Tự lấy/trả connection, tự COMMIT.
//   queryOne(sql, binds)           -> 1 dòng hoặc null.
//   withTransaction(async (conn) => { ... })
//       -> mọi câu lệnh chạy trên CÙNG 1 connection; COMMIT nếu hàm chạy xong, ROLLBACK nếu có lỗi.
//
// Trong transaction dùng exec(conn, sql, binds) thay cho query(...) để không lấy connection mới.
// LUÔN dùng bind variable (:id), không nối chuỗi vào SQL.
import oracledb from "oracledb";
import { env } from "../config/env.js";

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
oracledb.autoCommit = false; // giữ mặc định: chỉ COMMIT khi gọi rõ ràng
oracledb.fetchAsString = [oracledb.CLOB];

let pool;

export async function initOracle() {
  pool = await oracledb.createPool({
    ...env.oracle,
    poolIncrement: 1,
    poolPingInterval: 60,
  });
  const conn = await pool.getConnection();
  await conn.close();
  return pool;
}

export async function closeOracle() {
  if (pool) await pool.close(5);
}

export const getPool = () => pool;

// ORDER_ID -> orderId, RATING_AVG -> ratingAvg
const camel = (s) => s.toLowerCase().replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
function mapRow(row) {
  const out = {};
  for (const k of Object.keys(row)) out[camel(k)] = row[k];
  return out;
}

/** Chạy 1 câu lệnh trên connection có sẵn (dùng bên trong withTransaction). */
export async function exec(conn, sql, binds = {}, options = {}) {
  if (env.logSql) console.log("[SQL]", sql.replace(/\s+/g, " ").trim(), binds);
  const result = await conn.execute(sql, binds, options);
  return {
    rows: (result.rows || []).map(mapRow),
    rowsAffected: result.rowsAffected,
    outBinds: result.outBinds,
  };
}

/** Câu lệnh đơn lẻ: tự lấy connection, chạy, COMMIT (nếu là DML) rồi trả connection về pool. */
export async function query(sql, binds = {}, options = {}) {
  const conn = await pool.getConnection();
  try {
    const r = await exec(conn, sql, binds, { autoCommit: true, ...options });
    return options.raw ? r : r.rows;
  } finally {
    await conn.close();
  }
}

export async function queryOne(sql, binds = {}) {
  const rows = await query(sql, binds);
  return rows[0] ?? null;
}

/** Gom nhiều câu lệnh thành 1 transaction ACID. */
export async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
  }
}

export { oracledb };
