// Phân trang, khớp với dạng { page, totalPages } backend trả về.
//   <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
export default function Pagination({ page, totalPages, onChange }) {
  if (!totalPages || totalPages <= 1) return null;
  const pages = [];
  const from = Math.max(1, page - 2), to = Math.min(totalPages, page + 2);
  if (from > 1) pages.push(1, from > 2 ? "…" : null);
  for (let p = from; p <= to; p++) pages.push(p);
  if (to < totalPages) pages.push(to < totalPages - 1 ? "…" : null, totalPages);

  return (
    <nav className="row" style={{ justifyContent: "center", gap: 6, padding: "12px 0" }} aria-label="Phân trang">
      <button className="btn btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>‹ Trước</button>
      {pages.filter((p) => p !== null).map((p, i) =>
        p === "…" ? <span key={`gap${i}`} className="muted">…</span> : (
          <button key={p} className={`btn btn-sm ${p === page ? "btn-primary" : ""}`} aria-current={p === page ? "page" : undefined} onClick={() => onChange(p)}>{p}</button>
        )
      )}
      <button className="btn btn-sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Sau ›</button>
    </nav>
  );
}
