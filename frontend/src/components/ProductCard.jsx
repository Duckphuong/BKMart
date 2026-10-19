// Thẻ sản phẩm dùng ở trang chủ, tìm kiếm, danh mục, shop, flash sale.
//   <ProductCard product={{ productId, name, price, thumbnailUrl, soldCount, ratingAvg, salePrice? }} />
// Tên field khớp với kết quả camelCase mà backend trả từ bảng PRODUCTS.
import { Link } from "react-router-dom";
import { formatVND, formatNumber, discountPercent } from "../utils/format";
import Rating from "./Rating";
import "./ProductCard.css";

export default function ProductCard({ product }) {
  const { productId, name, price, salePrice, thumbnailUrl, soldCount, ratingAvg, stock } = product;
  const finalPrice = salePrice ?? price;
  const off = discountPercent(price, finalPrice);
  return (
    <Link to={`/products/${productId}`} className="product-card">
      <div className="product-thumb">
        <img src={thumbnailUrl} alt="" loading="lazy" />
        {off > 0 && <span className="product-off">-{off}%</span>}
        {stock === 0 && <span className="product-soldout">Hết hàng</span>}
      </div>
      <div className="product-info">
        <div className="product-name" title={name}>{name}</div>
        <div className="product-bottom">
          <span className="price">{formatVND(finalPrice)}</span>
          {off > 0 && <s className="muted product-old">{formatVND(price)}</s>}
        </div>
        <div className="product-meta">
          {ratingAvg > 0 && <Rating value={ratingAvg} size={11} />}
          <span className="spacer" />
          <span>Đã bán {formatNumber(soldCount, { compact: true })}</span>
        </div>
      </div>
    </Link>
  );
}
