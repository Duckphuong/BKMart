// TV2 — F4 · Chi tiết sản phẩm (Oracle PRODUCTS + SHOPS + Mongo product_details) & Đánh giá (Mongo reviews $group)
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { useFetch } from "../../hooks/useFetch";
import Breadcrumb from "../../components/Breadcrumb";
import Icon from "../../components/Icon";
import Pagination from "../../components/Pagination";
import Rating from "../../components/Rating";
import { EmptyState, ErrorBox, Loading } from "../../components/States";
import { useToast } from "../../components/Toast";
import { discountPercent, formatDate, formatNumber, formatVND } from "../../utils/format";
import "./ProductDetailPage.css";

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();

  const {
    data: product,
    loading,
    error,
    reload: reloadProduct,
  } = useFetch(() => api.get(`/products/${id}`), [id, user?.id]);

  const [activeImage, setActiveImage] = useState("");
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [addingCart, setAddingCart] = useState(false);

  // Bộ lọc & phân trang danh sách review
  const [ratingFilter, setRatingFilter] = useState("");
  const [reviewPage, setReviewPage] = useState(1);
  const {
    data: reviewsData,
    loading: reviewsLoading,
    error: reviewsError,
    reload: reloadReviews,
  } = useFetch(
    () =>
      api.get(`/products/${id}/reviews`, {
        rating: ratingFilter || undefined,
        page: reviewPage,
        pageSize: 8,
      }),
    [id, ratingFilter, reviewPage]
  );

  // Form gửi đánh giá mới
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewFormError, setReviewFormError] = useState(null);

  useEffect(() => {
    if (!product) return;
    const imgs = product.details?.images?.length ? product.details.images : [product.thumbnailUrl];
    setActiveImage(imgs[0] || "");
    setSelectedVariantIndex(0);
    setQuantity(1);
  }, [product]);

  const images = useMemo(() => {
    if (!product) return [];
    const list = [product.thumbnailUrl, ...(product.details?.images || [])].filter(Boolean);
    return [...new Set(list)];
  }, [product]);

  if (loading) return <div className="container page"><Loading /></div>;
  if (error) return <div className="container page"><ErrorBox error={error} onRetry={reloadProduct} /></div>;
  if (!product) return null;

  const variants = product.details?.variants || [];
  // Giá hiển thị = đúng giá sẽ tính khi mua qua giỏ hàng (PRODUCTS.price).
  // Giỏ hàng/đơn hàng chưa lưu phân loại nên không cộng priceDelta; giá flash sale chỉ áp dụng
  // khi mua ở trang Flash Sale (mỗi người 1 suất), nên hiện thành dòng riêng bên dưới.
  const currentPrice = product.price || 0;
  const flash = product.flashSale && product.flashSale.sold < product.flashSale.quantity ? product.flashSale : null;
  const flashOff = flash ? discountPercent(currentPrice, flash.salePrice) : 0;

  const summary = reviewsData?.summary || product.reviewSummary || {
    ratingAvg: product.ratingAvg || 0,
    ratingCount: product.ratingCount || 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };

  async function handleAddToCart(goToCart = false) {
    if (!user) {
      toast.info("Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng");
      navigate("/login", { state: { from: `/products/${id}` } }); // đăng nhập xong quay lại đúng sản phẩm
      return;
    }
    setAddingCart(true);
    try {
      await api.post("/cart/items", {
        productId: product.productId,
        quantity,
      });
      toast.success(`Đã thêm ${quantity} sản phẩm vào giỏ hàng`);
      window.dispatchEvent(new Event("bkmart:cart-updated"));
      if (goToCart) navigate("/cart");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAddingCart(false);
    }
  }

  async function handleReviewSubmit(e) {
    e.preventDefault();
    setReviewFormError(null);
    setSubmittingReview(true);
    try {
      await api.post(`/products/${product.productId}/reviews`, {
        rating: newRating,
        comment: newComment,
      });
      toast.success("Cảm ơn bạn đã gửi đánh giá sản phẩm!");
      setNewComment("");
      setNewRating(5);
      reloadProduct();
      reloadReviews();
    } catch (err) {
      setReviewFormError(err);
      toast.error(err.message);
    } finally {
      setSubmittingReview(false);
    }
  }

  const attributesEntries = Object.entries(product.details?.attributes || {});

  return (
    <div className="container page">
      <Breadcrumb
        items={[
          { label: "Trang chủ", to: "/" },
          ...(product.breadcrumb || []).map((b) => ({ label: b.name, to: `/categories/${b.slug}` })),
          { label: product.name },
        ]}
      />

      {/* Khối thông tin chính */}
      <section className="card product-detail-top">
        <div className="product-gallery">
          <div className="product-main-img">
            <img src={activeImage || product.thumbnailUrl} alt={product.name} />
          </div>
          {images.length > 1 && (
            <div className="product-thumbs">
              {images.map((imgUrl, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`product-thumb-btn ${activeImage === imgUrl ? "active" : ""}`}
                  onClick={() => setActiveImage(imgUrl)}
                  aria-label={`Ảnh sản phẩm ${idx + 1}`}
                >
                  <img src={imgUrl} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="product-summary">
          <h1 className="product-title">{product.name}</h1>

          <div className="product-stats-row">
            <div className="row" style={{ gap: 6 }}>
              <Rating value={summary.ratingAvg} size={15} showNumber />
            </div>
            <span className="product-stat-divider" />
            <span>
              <strong>{formatNumber(summary.ratingCount)}</strong> đánh giá
            </span>
            <span className="product-stat-divider" />
            <span>
              Đã bán <strong>{formatNumber(product.soldCount)}</strong>
            </span>
          </div>

          <div className="product-price-box">
            <span className="product-price-current">{formatVND(currentPrice)}</span>
          </div>
          {flash && (
            <div className="flash-note">
              <span className="badge badge-danger">FLASH SALE -{flashOff}%</span>
              <span>
                Giá <strong>{formatVND(flash.salePrice)}</strong> · còn {formatNumber(flash.quantity - flash.sold)} suất, mỗi người 1 suất
              </span>
              <Link to="/flash-sale" className="btn btn-sm btn-accent">Mua giá flash sale</Link>
            </div>
          )}

          {/* Chọn biến thể (từ MongoDB product_details.variants) */}
          {variants.length > 0 && (
            <div className="variant-row">
              <span className="muted">Phân loại:</span>
              <div className="row">
                {variants.map((v, idx) => {
                  const label = Object.values(v.options || {}).join(" · ") || v.sku;
                  return (
                    <button
                      key={v.sku || idx}
                      type="button"
                      className={`variant-btn ${selectedVariantIndex === idx ? "active" : ""}`}
                      onClick={() => setSelectedVariantIndex(idx)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <span />
              <span className="muted" style={{ fontSize: 13 }}>
                Các mẫu cùng giá. Hãy ghi mẫu bạn chọn vào ô “Ghi chú” khi đặt hàng.
              </span>
            </div>
          )}

          {/* Chọn số lượng */}
          <div className="variant-row">
            <label htmlFor="detail-qty-input" className="muted">Số lượng:</label>
            <div className="row" style={{ gap: 14 }}>
              <div className="qty-control">
                <button
                  type="button"
                  disabled={quantity <= 1 || product.stock === 0}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Giảm số lượng"
                >
                  −
                </button>
                <input
                  id="detail-qty-input"
                  type="number"
                  min="1"
                  max={Math.max(1, product.stock)}
                  value={quantity}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 1;
                    setQuantity(Math.min(Math.max(1, val), Math.max(1, product.stock)));
                  }}
                />
                <button
                  type="button"
                  disabled={quantity >= product.stock || product.stock === 0}
                  onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                  aria-label="Tăng số lượng"
                >
                  +
                </button>
              </div>
              <span className="muted">
                {product.stock > 0 ? `${formatNumber(product.stock)} sản phẩm có sẵn` : "Tạm hết hàng"}
              </span>
            </div>
          </div>

          {/* Các nhãn tags */}
          {product.details?.tags?.length > 0 && (
            <div className="variant-row">
              <span className="muted">Từ khóa:</span>
              <div className="row">
                {product.details.tags.map((tag) => (
                  <Link key={tag} to={`/search?q=${encodeURIComponent(tag)}`} className="badge badge-brand">
                    #{tag}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Nút mua hàng */}
          <div className="row" style={{ gap: 12, marginTop: 6 }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={product.stock === 0 || addingCart}
              onClick={() => handleAddToCart(false)}
            >
              <Icon name="cart" size={16} /> Thêm vào giỏ hàng
            </button>
            <button
              type="button"
              className="btn btn-accent"
              disabled={product.stock === 0 || addingCart}
              onClick={() => handleAddToCart(true)}
            >
              Mua ngay
            </button>
          </div>
        </div>
      </section>

      {/* Thông tin Shop (JOIN SHOPS từ Oracle) */}
      <section className="card shop-banner">
        <div className="shop-avatar">{product.shop?.name?.charAt(0) || "S"}</div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 16 }}>{product.shop?.name}</div>
          <div className="muted" style={{ fontSize: 13 }}>
            {product.shop?.address} · {formatNumber(product.shop?.productCount)} sản phẩm đang bán
          </div>
          {product.shop?.description && (
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{product.shop.description}</div>
          )}
        </div>
        <span className="spacer" />
        <Link
          to={`/search?shopId=${product.shop?.id}&shopName=${encodeURIComponent(product.shop?.name || "")}`}
          className="btn btn-sm"
        >
          Xem sản phẩm của Shop
        </Link>
      </section>

      {/* Thuộc tính linh hoạt & mô tả chi tiết (từ MongoDB product_details) */}
      <section className="card">
        <div className="card-title">Thông số chi tiết</div>
        <div className="attr-grid">
          <div className="attr-label">Danh mục</div>
          <div>
            {(product.breadcrumb || []).map((b) => b.name).join(" › ")}
          </div>
          <div className="attr-label">Kho hàng</div>
          <div>{formatNumber(product.stock)}</div>
          <div className="attr-label">Gửi từ</div>
          <div>{product.shop?.address || "Việt Nam"}</div>
          {attributesEntries.map(([key, val]) => (
            <div key={key} style={{ display: "contents" }}>
              <div className="attr-label" style={{ textTransform: "capitalize" }}>{key}</div>
              <div>{String(val)}</div>
            </div>
          ))}
        </div>

        <div className="card-title" style={{ marginTop: 22 }}>Mô tả sản phẩm</div>
        <div style={{ whiteSpace: "pre-line", lineHeight: 1.65 }}>
          {product.details?.description || "Sản phẩm chính hãng phân phối trên BKMart."}
        </div>
      </section>

      {/* Đánh giá sản phẩm (MongoDB reviews + $group phân bố sao) */}
      <section className="card">
        <div className="card-title">Đánh giá sản phẩm</div>

        <div className="review-overview">
          <div style={{ textAlign: "center" }}>
            <div className="review-score-big">
              {Number(summary.ratingAvg || 0).toFixed(1)} <span style={{ fontSize: 16 }}>trên 5</span>
            </div>
            <div style={{ display: "flex", justifyContent: "center", margin: "6px 0" }}>
              <Rating value={summary.ratingAvg} size={18} />
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              {formatNumber(summary.ratingCount)} đánh giá
            </div>
          </div>

          <div>
            <div className="review-bars">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = summary.distribution?.[star] || 0;
                const pct = summary.ratingCount > 0 ? Math.round((count / summary.ratingCount) * 100) : 0;
                return (
                  <div key={star} className="review-bar-row">
                    <span>{star} sao</span>
                    <div className="review-bar-track">
                      <div className="review-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="muted" style={{ textAlign: "right" }}>{count}</span>
                  </div>
                );
              })}
            </div>

            <div className="row" style={{ marginTop: 12 }}>
              <button
                type="button"
                className={`btn btn-sm ${ratingFilter === "" ? "btn-primary" : ""}`}
                onClick={() => {
                  setRatingFilter("");
                  setReviewPage(1);
                }}
              >
                Tất cả ({summary.ratingCount})
              </button>
              {[5, 4, 3, 2, 1].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`btn btn-sm ${Number(ratingFilter) === star ? "btn-primary" : ""}`}
                  onClick={() => {
                    setRatingFilter(String(star));
                    setReviewPage(1);
                  }}
                >
                  {star} Sao ({summary.distribution?.[star] || 0})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Form viết đánh giá (chỉ mở khi người dùng có đơn DELIVERED chứa sản phẩm) */}
        {product.reviewEligibility?.canReview ? (
          <form className="card form" style={{ background: "var(--bg)", marginBottom: 16 }} onSubmit={handleReviewSubmit}>
            <strong>Viết đánh giá của bạn (Đơn hàng #{product.reviewEligibility.eligibleOrderIds[0]} đã giao)</strong>
            <div className="field">
              <label htmlFor="review-rating-select">Mức độ hài lòng</label>
              <div className="row" id="review-rating-select">
                {[5, 4, 3, 2, 1].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={`btn btn-sm ${newRating === star ? "btn-primary" : ""}`}
                    onClick={() => setNewRating(star)}
                  >
                    {star} ★
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="review-comment-input">Nhận xét sản phẩm</label>
              <textarea
                id="review-comment-input"
                rows={3}
                className={`input ${reviewFormError?.fieldErrors?.comment ? "invalid" : ""}`}
                placeholder="Chia sẻ trải nghiệm thực tế của bạn về chất lượng sản phẩm..."
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                required
              />
              {reviewFormError?.fieldErrors?.comment && (
                <span className="field-error">{reviewFormError.fieldErrors.comment}</span>
              )}
            </div>
            <div className="row">
              <button type="submit" className="btn btn-primary" disabled={submittingReview}>
                {submittingReview ? "Đang gửi..." : "Gửi đánh giá"}
              </button>
            </div>
          </form>
        ) : (
          <div className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
            {!user
              ? "Đăng nhập và mua sản phẩm để gửi đánh giá."
              : product.reviewEligibility?.reason === "ALREADY_REVIEWED"
              ? "Bạn đã đánh giá sản phẩm này cho đơn hàng đã mua."
              : "Chỉ khách hàng đã mua và nhận hàng thành công (trạng thái Đã giao) mới có thể viết đánh giá."}
          </div>
        )}

        {reviewsLoading && <Loading text="Đang tải đánh giá..." />}
        {reviewsError && <ErrorBox error={reviewsError} onRetry={reloadReviews} />}
        {reviewsData && reviewsData.items.length === 0 && (
          <EmptyState title="Chưa có đánh giá nào cho mức sao này" />
        )}
        {reviewsData && reviewsData.items.length > 0 && (
          <>
            <div>
              {reviewsData.items.map((rev, idx) => (
                <div key={`${rev.orderId}-${idx}`} className="review-item">
                  <div className="row">
                    <strong>{rev.userName || `Khách hàng #${rev.userId}`}</strong>
                    <Rating value={rev.rating} size={13} />
                    <span className="muted" style={{ fontSize: 12 }}>
                      {formatDate(rev.createdAt)} · Đơn #{rev.orderId}
                    </span>
                  </div>
                  <div>{rev.comment}</div>
                  {rev.images?.length > 0 && (
                    <div className="row" style={{ marginTop: 4 }}>
                      {rev.images.map((img, i) => (
                        <img
                          key={i}
                          src={img}
                          alt=""
                          style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 4 }}
                        />
                      ))}
                    </div>
                  )}
                  {rev.sellerReply?.content && (
                    <div className="seller-reply-box">
                      <strong>Phản hồi của Người bán:</strong>
                      <div>{rev.sellerReply.content}</div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            <Pagination
              page={reviewsData.page}
              totalPages={reviewsData.totalPages}
              onChange={setReviewPage}
            />
          </>
        )}
      </section>
    </div>
  );
}
