import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useFetch } from "../hooks/useFetch";
import { Loading, ErrorBox, EmptyState, ProductGridSkeleton } from "../components/States";
import ProductCard from "../components/ProductCard";
import Pagination from "../components/Pagination";
import { Countdown, FlashSaleCard, serverOffsetOf } from "../components/FlashSale";
import { formatDate } from "../utils/format";
import Icon from "../components/Icon";
import "./HomePage.css";

// Màu nền cho ô danh mục, theo thứ tự danh mục gốc
const TILE_TONES = ["#e8f1fd", "#fdece7", "#e3f5ec", "#f1ebfb", "#fdf3e1", "#fbe7ef", "#e6f4f6", "#eef0f3"];

export default function HomePage() {
  const { data: tree, loading, error, reload } = useFetch(() => api.get("/categories"), []);
  const [page, setPage] = useState(1);
  const {
    data: productsData,
    loading: productsLoading,
    error: productsError,
    reload: reloadProducts,
  } = useFetch(() => api.get("/products", { sort: "popular", page, pageSize: 18 }), [page]);
  // F8 (TV4): dải flash sale
  const { data: flash, loading: flashLoading, error: flashError, reload: reloadFlash } = useFetch(() => api.get("/flash-sales/current"), []);
  const flashOffset = useMemo(() => serverOffsetOf(flash?.serverTime), [flash?.serverTime]);
  const flashEndsAt = flash?.running.reduce((m, s) => (!m || new Date(s.endAt) < new Date(m) ? s.endAt : m), null);

  return (
    <div className="container page">
      <section className="hero">
        <div className="hero-main">
          <span className="hero-eyebrow">Sale giữa tháng · 15.10 – 31.10</span>
          <h1>Săn deal tới 50%<br />cho đồ công nghệ & thời trang</h1>
          <p>Hơn 2.000 sản phẩm từ 50 shop. Miễn phí vận chuyển cho đơn từ 300.000 ₫.</p>
          <div className="row">
            <Link to="/flash-sale" className="btn btn-accent"><Icon name="bolt" /> Vào Flash Sale</Link>
            <Link to="/search?q=" className="btn hero-ghost">Xem tất cả sản phẩm</Link>
          </div>
        </div>
        <div className="hero-side">
          <div className="hero-voucher"><strong>BKMART1010</strong><span>Giảm 30.000 ₫ cho đơn từ 199.000 ₫</span></div>
          <div className="hero-voucher"><strong>FREESHIP15K</strong><span>Giảm 15.000 ₫ phí vận chuyển</span></div>
        </div>
      </section>

      <section className="card">
        <div className="card-title">Danh mục</div>
        {loading && <Loading />}
        {error && <ErrorBox error={error} onRetry={reload} />}
        {tree && (
          <div className="category-grid">
            {tree.flatMap((root, i) =>
              root.children.map((c) => (
                <Link key={c.id} to={`/categories/${c.slug}`} className="category-tile">
                  <span className="category-icon" style={{ background: TILE_TONES[i % TILE_TONES.length] }}>{c.name.charAt(0)}</span>
                  <span className="category-name">{c.name}</span>
                  <span className="muted category-count">{c.productCount} sản phẩm</span>
                </Link>
              ))
            )}
          </div>
        )}
      </section>

      <section className="card flash-strip">
        <div className="row">
          <span className="flash-title"><Icon name="bolt" filled /> FLASH SALE</span>
          {flashEndsAt && <Countdown to={flashEndsAt} offset={flashOffset} onEnd={reloadFlash} />}
          <span className="spacer" />
          <Link to="/flash-sale" className="muted">Xem tất cả ›</Link>
        </div>
        {flashLoading && !flash && <Loading />}
        {flashError && <ErrorBox error={flashError} onRetry={reloadFlash} />}
        {flash && !flash.running.length && (
          <EmptyState title="Chưa có flash sale đang diễn ra"
            description={flash.upcoming.length ? `Đợt tiếp theo mở bán lúc ${formatDate(flash.upcoming[0].startAt)}` : "Quay lại sau nhé!"} />
        )}
        {flash?.running.length > 0 && (
          <div className="fs-row">
            {flash.running.map((s) => (
              <FlashSaleCard key={s.flashSaleId} sale={s} compact
                action={<Link to="/flash-sale" className="btn btn-sm btn-accent btn-block">{s.remaining > 0 ? "Mua ngay" : "Đã hết suất"}</Link>} />
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <div className="card-title" style={{ marginBottom: 0 }}>Gợi ý hôm nay</div>
          <span className="spacer" />
          <Link to="/search?sort=popular" className="muted">Tìm kiếm nâng cao ›</Link>
        </div>
        {productsLoading && <ProductGridSkeleton count={12} />}
        {productsError && <ErrorBox error={productsError} onRetry={reloadProducts} />}
        {productsData && productsData.items.length === 0 && (
          <EmptyState title="Chưa có sản phẩm nào" />
        )}
        {productsData && productsData.items.length > 0 && (
          <>
            <div className="grid-products">
              {productsData.items.map((p) => (
                <ProductCard key={p.productId} product={p} />
              ))}
            </div>
            <Pagination page={productsData.page} totalPages={productsData.totalPages} onChange={setPage} />
          </>
        )}
      </section>
    </div>
  );
}
