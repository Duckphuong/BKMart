// TV1 — topic 01 (Storage) + topic 06 (Backup & recovery) đưa vào ứng dụng.
import { ObjectId } from "mongodb";
import { query, queryOne } from "../../db/oracle.js";
import { col } from "../../db/mongo.js";

export const APP_COLLECTIONS = ["product_details", "reviews", "carts", "activity_logs", "backup_logs"];

/**
 * Dung lượng thật của từng bảng ứng dụng = segment bảng + segment index + segment LOB của bảng đó.
 * Bỏ các bảng thí nghiệm EXP_* và bảng trong thùng rác (BIN$...).
 */
export function oracleSegments() {
  return query(
    `SELECT t.table_name, t.num_rows, t.blocks, t.avg_row_len, t.pct_free, t.compression, t.last_analyzed,
            ROUND(NVL(SUM(CASE WHEN x.kind = 'TABLE' THEN x.bytes END), 0) / 1024 / 1024, 3) AS table_mb,
            ROUND(NVL(SUM(CASE WHEN x.kind = 'INDEX' THEN x.bytes END), 0) / 1024 / 1024, 3) AS index_mb,
            ROUND(NVL(SUM(CASE WHEN x.kind = 'LOB'   THEN x.bytes END), 0) / 1024 / 1024, 3) AS lob_mb,
            NVL(SUM(CASE WHEN x.kind = 'TABLE' THEN x.extents END), 0) AS extents
     FROM user_tables t
     LEFT JOIN (
       SELECT s.bytes, s.extents,
              CASE WHEN s.segment_type LIKE 'LOB%' THEN 'LOB' WHEN s.segment_type LIKE 'INDEX%' THEN 'INDEX' ELSE 'TABLE' END AS kind,
              COALESCE(l.table_name, i.table_name, s.segment_name) AS owner_table
       FROM user_segments s
       LEFT JOIN user_lobs l ON s.segment_name IN (l.segment_name, l.index_name)
       LEFT JOIN user_indexes i ON i.index_name = s.segment_name
     ) x ON x.owner_table = t.table_name
     WHERE t.table_name NOT LIKE 'EXP%' AND t.table_name NOT LIKE 'BIN$%' AND t.table_name <> 'CHAINED_ROWS'
       AND t.table_name NOT LIKE 'SYS\\_%' ESCAPE '\\'   -- vd SYS_TEMP_FBT: bảng tạm Oracle tạo khi FLASHBACK TABLE
       AND t.dropped = 'NO'
     GROUP BY t.table_name, t.num_rows, t.blocks, t.avg_row_len, t.pct_free, t.compression, t.last_analyzed
     ORDER BY table_mb + index_mb + lob_mb DESC`
  );
}

export function oracleTablespace() {
  return queryOne(
    `SELECT default_tablespace AS tablespace,
            (SELECT value FROM nls_database_parameters WHERE parameter = 'NLS_CHARACTERSET') AS charset
     FROM user_users`
  );
}

export async function mongoStats() {
  const rows = [];
  for (const name of APP_COLLECTIONS) {
    const s = await col(name).aggregate([{ $collStats: { storageStats: {} } }]).next();
    const st = s.storageStats;
    rows.push({
      collection: name,
      count: st.count,
      avgObjSize: st.avgObjSize ?? 0,
      dataMb: st.size / 1024 / 1024,
      storageMb: st.storageSize / 1024 / 1024,
      indexMb: st.totalIndexSize / 1024 / 1024,
      indexes: st.nindexes,
      compressor: (st.wiredTiger?.creationString?.match(/block_compressor=(\w*)/) || [])[1] || "?",
    });
  }
  return rows;
}

/** Bảng được phép xem bằng Flashback Query (whitelist: tên bảng không thể bind trong SQL) */
export const FLASHBACK_TABLES = ["ORDERS", "ORDER_ITEMS", "PAYMENTS", "PRODUCTS", "USERS", "SHOPS", "CATEGORIES", "VOUCHERS"];

/** Số dòng hiện tại và số dòng của cùng bảng tại N phút trước (đọc từ UNDO, không sửa gì) */
export function flashbackCount(table, minutesAgo) {
  if (!FLASHBACK_TABLES.includes(table)) throw new Error("Bảng không hợp lệ");
  return queryOne(
    `SELECT (SELECT COUNT(*) FROM ${table}) AS now_count,
            (SELECT COUNT(*) FROM ${table} AS OF TIMESTAMP (SYSTIMESTAMP - NUMTODSINTERVAL(:m, 'MINUTE'))) AS past_count,
            TO_CHAR(SYSTIMESTAMP - NUMTODSINTERVAL(:m, 'MINUTE'), 'DD/MM/YYYY HH24:MI:SS') AS past_time
     FROM dual`,
    { m: minutesAgo }
  );
}

// ---------- backup_logs (MongoDB) ----------
export const insertLog = (doc) => col("backup_logs").insertOne(doc);
export const updateLog = (id, set) => col("backup_logs").updateOne({ _id: new ObjectId(id) }, { $set: set });
export const findRunning = (type) => col("backup_logs").findOne({ type, status: "RUNNING" });
export const listLogs = (limit = 30) => col("backup_logs").find({}).sort({ startedAt: -1 }).limit(limit).toArray();
/** Bản ghi RUNNING bị bỏ dở (vd backend tắt giữa chừng) -> đánh dấu FAILED */
export const failStale = (before) =>
  col("backup_logs").updateMany({ status: "RUNNING", startedAt: { $lt: before } }, { $set: { status: "FAILED", error: "Tiến trình sao lưu bị dừng giữa chừng", finishedAt: new Date() } });
