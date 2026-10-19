// TV4 — F9 · Thống kê của shop
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function SellerDashboardPage() {
  return (
    <FeaturePage
      title="Doanh thu"
      dashboard
      owner="TV4"
      feature="F9 · Thống kê của shop"
      api={["GET /api/stats/shop/revenue?from=&to=","GET /api/stats/shop/top-products"]}
    >
      <ul>
        <li>Biểu đồ doanh thu theo tháng (SUM ... GROUP BY TRUNC(created_at,'MM'))</li>
        <li>Top sản phẩm bán chạy hơn mức trung bình của shop (subquery)</li>
      </ul>
    </FeaturePage>
  );
}
