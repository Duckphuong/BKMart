// 3 trạng thái mà MỌI màn hình gọi API đều phải xử lý: đang tải / rỗng / lỗi.
//   if (loading) return <Loading />;
//   if (error) return <ErrorBox error={error} onRetry={reload} />;
//   if (!data.items.length) return <EmptyState title="Chưa có đơn hàng nào" />;
import "./States.css";

export function Loading({ text = "Đang tải..." }) {
  return <div className="state"><span className="spinner" aria-hidden="true" /> {text}</div>;
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="state state-empty">
      <div className="state-title">{title}</div>
      {description && <div className="muted">{description}</div>}
      {action}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="state state-error" role="alert">
      <div className="state-title">{error?.message || "Đã có lỗi xảy ra"}</div>
      {error?.dbError && <code className="db-error">{error.dbError}</code>}
      {onRetry && <button type="button" className="btn btn-sm" onClick={onRetry}>Thử lại</button>}
    </div>
  );
}

/** Khung xương khi đang tải lưới sản phẩm */
export function ProductGridSkeleton({ count = 12 }) {
  return (
    <div className="grid-products">
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton-card" />)}
    </div>
  );
}
