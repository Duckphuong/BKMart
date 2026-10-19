// TV2 — F3 · Tìm kiếm & lọc sản phẩm
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function SearchPage() {
  return (
    <FeaturePage
      title="Kết quả tìm kiếm"
      owner="TV2"
      feature="F3 · Tìm kiếm & lọc sản phẩm"
      api={["GET /api/products?q=&categoryId=&minPrice=&maxPrice=&minRating=&inStock=&sort=&page="]}
    >
      <ul>
        <li>Đọc từ khóa từ URL: useSearchParams().get("q")</li>
        <li>Bộ lọc bên trái: danh mục, khoảng giá, số sao, còn hàng</li>
        <li>Sắp xếp: Liên quan / Mới nhất / Bán chạy / Giá tăng / Giá giảm</li>
        <li>Lưới {"<"}ProductCard{">"} + {"<"}Pagination{">"}, có {"<"}ProductGridSkeleton{">"} khi đang tải</li>
        <li>Câu truy vấn phải dùng index đã thiết kế ở topic 02 (Indexing)</li>
      </ul>
    </FeaturePage>
  );
}
