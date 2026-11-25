// TV4 — F9 · Số liệu nhanh toàn sàn (mỗi thẻ là 1 subquery vô hướng trong 1 câu SELECT ... FROM dual)
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox } from "../../components/States";
import { StatGrid, StatCard, HBars, pctChange } from "../../components/Stats";
import { formatVND, formatNumber, ORDER_STATUS } from "../../utils/format";

export default function AdminHomePage() {
  const { data, loading, error, reload } = useFetch(() => api.get("/stats/admin/summary"), []);

  return (
    <>
      <div className="row">
        <h1 style={{ fontSize: 22 }}>Tổng quan quản trị</h1>
        <span className="spacer" />
        <Link to="/admin/dashboard" className="btn btn-sm btn-outline">Xem thống kê chi tiết</Link>
      </div>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && (
        <>
          <StatGrid>
            <StatCard label="Đơn hàng hôm nay" value={formatNumber(data.ordersToday)} hint={`${formatNumber(data.pendingOrders)} đơn đang chờ xác nhận`} />
            <StatCard label="GMV tháng này" tone="accent" value={formatVND(data.gmvMonth)} delta={pctChange(data.gmvMonth, data.gmvLastMonth)} hint="so với tháng trước" />
            <StatCard label="Shop đang hoạt động" tone="success" value={`${formatNumber(data.activeShops)} / ${formatNumber(data.totalShops)}`} />
            <StatCard label="Người dùng mới (30 ngày)" value={formatNumber(data.newUsers30d)} hint={`tổng ${formatNumber(data.totalUsers)}`} />
            <StatCard label="Sản phẩm đang bán" value={formatNumber(data.activeProducts)} />
            <StatCard label="Flash sale đang chạy" tone="warning" value={formatNumber(data.runningFlashSales)} hint={<Link to="/admin/flash-sales">Quản lý ›</Link>} />
          </StatGrid>
          <section className="card">
            <div className="card-title">Đơn hàng theo trạng thái</div>
            <HBars format={formatNumber} items={Object.entries(ORDER_STATUS).map(([k, v]) => ({ label: v.label, value: data.ordersByStatus[k] || 0, tone: v.tone === "brand" ? undefined : v.tone }))} />
          </section>
        </>
      )}
    </>
  );
}
