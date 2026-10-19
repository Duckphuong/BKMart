// TV1 — Topic 01 (Storage) + Topic 06 (Backup & recovery) trong ứng dụng
//  - Tạo bản sao lưu Data Pump / mongodump, xem lịch sử (tự cập nhật khi đang chạy)
//  - Flashback Query: số dòng của 1 bảng tại N phút trước
//  - Dung lượng lưu trữ thật của từng bảng Oracle / collection MongoDB
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import { useToast } from "../../components/Toast";
import { useConfirm } from "../../components/Modal";
import { formatDate, formatNumber } from "../../utils/format";

const STATUS = { RUNNING: ["Đang chạy", "warning"], SUCCESS: ["Thành công", "success"], FAILED: ["Lỗi", "danger"] };
const FLASHBACK_TABLES = ["ORDERS", "ORDER_ITEMS", "PAYMENTS", "PRODUCTS", "USERS", "SHOPS", "CATEGORIES", "VOUCHERS"];
const mb = (v) => `${Number(v || 0).toFixed(2)} MB`;
const bytes = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.round((b || 0) / 1024)} KB`);
const secs = (ms) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)} giây`);

const RESTORE_CMDS = [
  ["Oracle: khôi phục schema từ file Data Pump", "docker exec -it bkmart-oracle impdp system/BkSys#2026@FREEPDB1 directory=BK_BACKUP dumpfile=<tên file .dmp> table_exists_action=REPLACE"],
  ["MongoDB: khôi phục database từ file archive", "docker exec -it bkmart-mongo mongorestore --gzip --archive=/opt/bkmart/backups/<tên file .archive.gz> --drop"],
  ["Oracle: quay ngược bảng xóa nhầm (trong ~15 phút)", "FLASHBACK TABLE orders, order_items, payments TO TIMESTAMP SYSTIMESTAMP - INTERVAL '5' MINUTE;"],
];

function BackupSection() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: logs, loading, error, reload } = useFetch(() => api.get("/admin/storage/backups"), []);
  const running = logs?.some((l) => l.status === "RUNNING");

  // Khi còn bản sao lưu đang chạy: 3 giây hỏi lại 1 lần
  useEffect(() => {
    if (!running) return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [running, reload]);

  const start = async (type, label, note) => {
    if (!(await confirm({ title: `Tạo bản sao lưu ${label}?`, message: note, confirmText: "Sao lưu" }))) return;
    try {
      await api.post("/admin/storage/backups", { type });
      toast.info(`Đang sao lưu ${label}...`);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row">
        <div className="card-title" style={{ margin: 0 }}>Sao lưu dữ liệu</div>
        <span className="spacer" />
        <button className="btn btn-primary" disabled={logs?.some((l) => l.type === "oracle-datapump" && l.status === "RUNNING")}
          onClick={() => start("oracle-datapump", "Oracle", "Xuất schema BKMART bằng Data Pump (expdp). Thường mất khoảng 1 phút.")}>Sao lưu Oracle (Data Pump)</button>
        <button className="btn btn-outline" disabled={logs?.some((l) => l.type === "mongodump" && l.status === "RUNNING")}
          onClick={() => start("mongodump", "MongoDB", "Xuất database bkmart bằng mongodump (nén gzip). Thường mất vài giây.")}>Sao lưu MongoDB (mongodump)</button>
      </div>
      <p className="muted" style={{ margin: 0 }}>File được lưu ở thư mục <code>backups/oracle</code> và <code>backups/mongo</code> trên máy chạy Docker.</p>
      {loading && !logs && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {logs && !logs.length && <EmptyState title="Chưa có bản sao lưu nào" description="Bấm một trong hai nút phía trên để tạo bản đầu tiên." />}
      {logs?.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Bắt đầu</th><th>Loại</th><th>Trạng thái</th><th>File</th><th style={{ textAlign: "right" }}>Dung lượng</th><th style={{ textAlign: "right" }}>Thời gian chạy</th><th>Người tạo</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{formatDate(l.startedAt)}</td>
                  <td>{l.label}</td>
                  <td><span className={`badge badge-${STATUS[l.status][1]}`}>{STATUS[l.status][0]}</span></td>
                  <td style={{ maxWidth: 360 }}>{l.file ? <code style={{ overflowWrap: "anywhere" }}>{l.file}</code> : <span className="field-error">{l.error}</span>}</td>
                  <td style={{ textAlign: "right" }}>{l.sizeBytes ? bytes(l.sizeBytes) : "—"}</td>
                  <td style={{ textAlign: "right" }}>{l.status === "RUNNING" ? "…" : secs(l.durationMs)}</td>
                  <td className="muted">{l.by?.email}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function FlashbackSection() {
  const [form, setForm] = useState({ table: "ORDERS", minutesAgo: 10 });
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const check = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResult(await api.get("/admin/storage/flashback", form));
    } catch (err) {
      setResult(null);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card-title" style={{ margin: 0 }}>Flashback Query: xem lại quá khứ (Oracle)</div>
      <p className="muted" style={{ margin: 0 }}>
        Đếm số dòng của bảng tại thời điểm trong quá khứ bằng <code>SELECT … AS OF TIMESTAMP</code> (đọc từ UNDO, không thay đổi dữ liệu).
        Dùng để phát hiện xóa nhầm trước khi quyết định khôi phục.
      </p>
      <form className="row" onSubmit={check}>
        <label htmlFor="fb-table">Bảng</label>
        <select id="fb-table" className="input" style={{ width: 170 }} value={form.table} onChange={(e) => setForm({ ...form, table: e.target.value })}>
          {FLASHBACK_TABLES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <label htmlFor="fb-minutes">tại</label>
        <input id="fb-minutes" className="input" style={{ width: 90 }} type="number" min="1" max="60" value={form.minutesAgo} onChange={(e) => setForm({ ...form, minutesAgo: e.target.value })} />
        <span>phút trước</span>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Đang xem..." : "Xem"}</button>
      </form>
      {error && <ErrorBox error={error} />}
      {result && (
        <div className="row" style={{ gap: 24 }}>
          <div><div className="muted">Hiện tại</div><div style={{ fontSize: 22, fontWeight: 600 }}>{formatNumber(result.nowCount)}</div></div>
          <div><div className="muted">Lúc {result.pastTime}</div><div style={{ fontSize: 22, fontWeight: 600 }}>{formatNumber(result.pastCount)}</div></div>
          <div>
            <div className="muted">Chênh lệch</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: result.diff < 0 ? "var(--danger)" : result.diff > 0 ? "var(--success)" : undefined }}>
              {result.diff > 0 ? "+" : ""}{formatNumber(result.diff)}
            </div>
          </div>
          {result.diff < 0 && <span className="badge badge-danger">Có {formatNumber(-result.diff)} dòng đã bị xóa kể từ thời điểm đó</span>}
        </div>
      )}
    </section>
  );
}

function StorageSection() {
  const { data, loading, error, reload } = useFetch(() => api.get("/admin/storage"), []);
  if (loading) return <section className="card"><Loading /></section>;
  if (error) return <section className="card"><ErrorBox error={error} onRetry={reload} /></section>;
  const { oracle, mongo } = data;
  return (
    <div className="grid-2col">
      <section className="card" style={{ minWidth: 0 }}>
        <div className="card-title">Oracle · tablespace {oracle.tablespace} · block 8KB · tổng {mb(oracle.totalMb)}</div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Bảng</th><th style={{ textAlign: "right" }}>Dòng</th><th style={{ textAlign: "right" }}>Block</th><th style={{ textAlign: "right" }}>Dòng/block</th><th style={{ textAlign: "right" }}>Bảng</th><th style={{ textAlign: "right" }}>Index</th></tr></thead>
            <tbody>
              {oracle.tables.map((t) => (
                <tr key={t.tableName}>
                  <td><code>{t.tableName}</code></td>
                  <td style={{ textAlign: "right" }}>{formatNumber(t.numRows)}</td>
                  <td style={{ textAlign: "right" }}>{formatNumber(t.blocks)}</td>
                  <td style={{ textAlign: "right" }}>{t.blocks ? (t.numRows / t.blocks).toFixed(1) : "—"}</td>
                  <td style={{ textAlign: "right" }}>{mb(t.tableMb)}</td>
                  <td style={{ textAlign: "right" }}>{mb(t.indexMb)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>Số dòng/block lấy từ thống kê optimizer (DBMS_STATS) nên có thể cũ hơn dữ liệu hiện tại.</p>
      </section>
      <section className="card" style={{ minWidth: 0 }}>
        <div className="card-title">MongoDB · {mongo.engine} · dữ liệu {mb(mongo.dataMb)} → trên đĩa {mb(mongo.totalMb)}</div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Collection</th><th style={{ textAlign: "right" }}>Document</th><th style={{ textAlign: "right" }}>TB / doc</th><th style={{ textAlign: "right" }}>BSON</th><th style={{ textAlign: "right" }}>Trên đĩa</th><th>Nén</th></tr></thead>
            <tbody>
              {mongo.collections.map((c) => (
                <tr key={c.collection}>
                  <td><code>{c.collection}</code></td>
                  <td style={{ textAlign: "right" }}>{formatNumber(c.count)}</td>
                  <td style={{ textAlign: "right" }}>{formatNumber(c.avgObjSize)} B</td>
                  <td style={{ textAlign: "right" }}>{mb(c.dataMb)}</td>
                  <td style={{ textAlign: "right" }}>{mb(c.storageMb + c.indexMb)}</td>
                  <td>{c.compressor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>"Trên đĩa" gồm dữ liệu đã nén và index. Chi tiết thí nghiệm: <code>topics/01-storage</code>.</p>
      </section>
    </div>
  );
}

export default function AdminBackupsPage() {
  const toast = useToast();
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast.success("Đã sao chép lệnh"); } catch { toast.error("Trình duyệt không cho sao chép, hãy bôi đen và copy tay"); }
  };
  return (
    <>
      <style>{`.grid-2col { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; } @media (max-width: 520px) { .grid-2col { grid-template-columns: 1fr; } }`}</style>
      <h1 style={{ fontSize: 22 }}>Lưu trữ &amp; sao lưu</h1>
      <BackupSection />
      <FlashbackSection />
      <StorageSection />
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="card-title" style={{ margin: 0 }}>Lệnh khôi phục (chạy tay, cần quyền quản trị máy chủ)</div>
        {RESTORE_CMDS.map(([label, cmd]) => (
          <div key={label} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="muted">{label}</span>
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <code style={{ flex: 1, minWidth: 0, overflowX: "auto", whiteSpace: "nowrap", padding: "6px 8px", background: "var(--bg)", borderRadius: 4 }}>{cmd}</code>
              <button className="btn btn-sm" onClick={() => copy(cmd)}>Sao chép</button>
            </div>
          </div>
        ))}
        <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Khôi phục về đúng thời điểm (PITR) bằng RMAN và oplog: xem <code>topics/06-backup-recovery</code>.</p>
      </section>
    </>
  );
}
