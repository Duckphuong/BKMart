// TV1 — trang Admin "Lưu trữ & sao lưu"
//  - Xem dung lượng thật của từng bảng Oracle / collection MongoDB (topic 01)
//  - Tạo bản sao lưu Data Pump / mongodump bằng 1 nút bấm, xem lịch sử (topic 06)
//  - Flashback Query: đếm số dòng của 1 bảng tại N phút trước (topic 06)
//
// Backend gọi `docker exec` tới container DB, nên chỉ chạy được khi backend chạy trên máy có Docker (cấu hình của BTL).
import { execFile } from "node:child_process";
import { HttpError } from "../../utils/http-error.js";
import { logActivity } from "../activity/activity.repository.js";
import * as repo from "./admin-storage.repository.js";

const BACKUP_JOBS = {
  "oracle-datapump": { container: "bkmart-oracle", script: "/opt/bkmart/oracle/backup_expdp.sh", hostDir: "backups/oracle", label: "Oracle Data Pump (expdp)" },
  mongodump: { container: "bkmart-mongo", script: "/opt/bkmart/mongo/backup_mongodump.sh", hostDir: "backups/mongo", label: "MongoDB mongodump" },
};
const TIMEOUT_MS = 10 * 60 * 1000;

export async function storageOverview() {
  const [oracle, tablespace, mongo] = await Promise.all([repo.oracleSegments(), repo.oracleTablespace(), repo.mongoStats()]);
  const sum = (rows, ...keys) => rows.reduce((s, r) => s + keys.reduce((a, k) => a + (r[k] || 0), 0), 0);
  return {
    oracle: { tablespace: tablespace.tablespace, charset: tablespace.charset, blockSize: 8192, tables: oracle, totalMb: sum(oracle, "tableMb", "indexMb", "lobMb") },
    mongo: { engine: "WiredTiger", collections: mongo, dataMb: sum(mongo, "dataMb"), totalMb: sum(mongo, "storageMb", "indexMb") },
  };
}

function runInContainer(container, script) {
  return new Promise((resolve, reject) => {
    execFile("docker", ["exec", container, "bash", script], { timeout: TIMEOUT_MS, env: { ...process.env, MSYS_NO_PATHCONV: "1" } }, (err, stdout, stderr) => {
      if (err) {
        const msg = err.code === "ENOENT" ? "Không tìm thấy lệnh docker trên máy chạy backend" : (stderr || err.message).trim().slice(-500);
        return reject(new Error(msg));
      }
      const m = stdout.match(/RESULT file=(\S+) size=(\d+)/);
      if (!m) return reject(new Error("Script không trả về kết quả: " + stdout.slice(-300)));
      resolve({ file: m[1], sizeBytes: Number(m[2]) });
    });
  });
}

/** Tạo bản ghi RUNNING rồi chạy nền; client hỏi lại GET /backups để thấy trạng thái mới */
export async function startBackup(user, type) {
  const job = BACKUP_JOBS[type];
  await repo.failStale(new Date(Date.now() - TIMEOUT_MS));
  if (await repo.findRunning(type)) throw HttpError.conflict(`Đang có một bản sao lưu ${job.label} chạy, vui lòng đợi`);

  const startedAt = new Date();
  const { insertedId } = await repo.insertLog({ type, status: "RUNNING", startedAt, by: { id: user.id, email: user.email } });
  logActivity(user.id, "BACKUP_START", { type });

  runInContainer(job.container, job.script)
    .then(({ file, sizeBytes }) => repo.updateLog(insertedId, { status: "SUCCESS", file: `${job.hostDir}/${file}`, sizeBytes, finishedAt: new Date(), durationMs: Date.now() - startedAt }))
    .catch((err) => repo.updateLog(insertedId, { status: "FAILED", error: err.message, finishedAt: new Date(), durationMs: Date.now() - startedAt }))
    .catch((err) => console.error("[backup] không cập nhật được backup_logs:", err.message));

  return { id: insertedId, type, status: "RUNNING", startedAt };
}

export async function listBackups() {
  const logs = await repo.listLogs();
  return logs.map(({ _id, ...l }) => ({ id: _id, ...l, label: BACKUP_JOBS[l.type]?.label }));
}

export async function flashback(table, minutesAgo) {
  try {
    const r = await repo.flashbackCount(table, minutesAgo);
    return { table, minutesAgo, ...r, diff: r.nowCount - r.pastCount };
  } catch (err) {
    // ORA-01555: snapshot too old (undo đã bị ghi đè)   ORA-08180: không có snapshot cho thời điểm đó
    // ORA-01466: bảng đã đổi cấu trúc sau thời điểm đó
    if ([1555, 8180, 1466].includes(err.errorNum))
      throw HttpError.badRequest(`Không còn dữ liệu UNDO cho ${minutesAgo} phút trước (vượt quá undo_retention hoặc bảng vừa bị đổi cấu trúc)`, [{ field: "minutesAgo", message: err.message.split("\n")[0] }]);
    throw err;
  }
}

export const FLASHBACK_TABLES = repo.FLASHBACK_TABLES;
export const BACKUP_TYPES = Object.keys(BACKUP_JOBS);
