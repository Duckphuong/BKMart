// TV4 — F9 · Dashboard thống kê
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function AdminDashboardPage() {
  return (
    <FeaturePage
      title="Thống kê toàn sàn"
      dashboard
      owner="TV4"
      feature="F9 · Dashboard thống kê"
      api={["GET /api/stats/admin/revenue","GET /api/stats/admin/top-shops","GET /api/stats/admin/inactive-buyers"]}
    >
      <ul>
        <li>Doanh thu theo tháng, top shop (JOIN + GROUP BY)</li>
        <li>Sản phẩm bán chạy hơn trung bình (subquery)</li>
        <li>Khách chưa từng mua (NOT EXISTS)</li>
      </ul>
    </FeaturePage>
  );
}
