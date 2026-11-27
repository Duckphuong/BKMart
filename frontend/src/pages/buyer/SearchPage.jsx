// TV2 — F3 · Tìm kiếm & lọc sản phẩm (sử dụng kết hợp Oracle ESR/Function-Based Index + MongoDB Text Index)
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { ErrorBox, EmptyState, ProductGridSkeleton } from "../../components/States";
import ProductCard from "../../components/ProductCard";
import Pagination from "../../components/Pagination";
import Rating from "../../components/Rating";
import { formatNumber, formatVND } from "../../utils/format";
import "./SearchPage.css";

const SORT_OPTIONS = [
  { value: "popular", label: "Phổ biến" },
  { value: "newest", label: "Mới nhất" },
  { value: "bestSelling", label: "Bán chạy" },
  { value: "priceAsc", label: "Giá: Thấp → Cao" },
  { value: "priceDesc", label: "Giá: Cao → Thấp" },
  { value: "ratingDesc", label: "Đánh giá cao" },
];

const PRICE_PRESETS = [
  { label: "Dưới 200k", min: "", max: "200000" },
  { label: "200k – 1 triệu", min: "200000", max: "1000000" },
  { label: "1 – 5 triệu", min: "1000000", max: "5000000" },
  { label: "Trên 5 triệu", min: "5000000", max: "" },
];

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get("q") || "";
  const categoryId = searchParams.get("categoryId") || "";
  const minPrice = searchParams.get("minPrice") || "";
  const maxPrice = searchParams.get("maxPrice") || "";
  const minRating = searchParams.get("minRating") || "";
  const inStock = searchParams.get("inStock") === "1";
  const sort = searchParams.get("sort") || "popular";
  const page = Number(searchParams.get("page")) || 1;
  const shopId = searchParams.get("shopId") || "";
  const shopName = searchParams.get("shopName") || "";

  const [minPriceInput, setMinPriceInput] = useState(minPrice);
  const [maxPriceInput, setMaxPriceInput] = useState(maxPrice);
  const [priceError, setPriceError] = useState("");

  useEffect(() => {
    setMinPriceInput(minPrice);
    setMaxPriceInput(maxPrice);
    setPriceError("");
  }, [minPrice, maxPrice]);

  const { data: categories } = useFetch(() => api.get("/categories"), []);

  const { data, loading, error, reload } = useFetch(
    () =>
      api.get("/products", {
        q: q || undefined,
        categoryId: categoryId || undefined,
        minPrice: minPrice || undefined,
        maxPrice: maxPrice || undefined,
        minRating: minRating || undefined,
        inStock: inStock ? "1" : undefined,
        sort,
        page,
        pageSize: 20,
        shopId: shopId || undefined,
      }),
    [q, categoryId, minPrice, maxPrice, minRating, inStock, sort, page, shopId]
  );

  function updateParams(patch) {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === null || v === "" || v === false) next.delete(k);
      else next.set(k, String(v));
    }
    if (!("page" in patch)) next.set("page", "1");
    setSearchParams(next);
  }

  function applyPriceRange(e) {
    e.preventDefault();
    const min = minPriceInput.trim() ? Number(minPriceInput) : null;
    const max = maxPriceInput.trim() ? Number(maxPriceInput) : null;
    if ((min !== null && (Number.isNaN(min) || min < 0)) || (max !== null && (Number.isNaN(max) || max < 0))) {
      setPriceError("Khoảng giá phải là số không âm");
      return;
    }
    if (min !== null && max !== null && min > max) {
      setPriceError("Giá tối thiểu không được lớn hơn giá tối đa");
      return;
    }
    setPriceError("");
    updateParams({ minPrice: min ?? "", maxPrice: max ?? "" });
  }

  function clearAllFilters() {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    // Đang xem sản phẩm của một shop thì giữ bộ lọc shop khi xóa các bộ lọc khác
    if (shopId) {
      next.set("shopId", shopId);
      if (shopName) next.set("shopName", shopName);
    }
    setSearchParams(next);
  }

  const hasFilters = Boolean(categoryId || minPrice || maxPrice || minRating || inStock);

  return (
    <div className="container page">
      <div className="search-layout">
        {/* Bộ lọc bên trái */}
        <aside className="card search-sidebar" aria-label="Bộ lọc tìm kiếm">
          <div className="row">
            <strong>Bộ lọc tìm kiếm</strong>
            <span className="spacer" />
            {hasFilters && (
              <button type="button" className="btn btn-sm" onClick={clearAllFilters}>
                Xóa lọc
              </button>
            )}
          </div>

          {/* Danh mục */}
          <div className="filter-group">
            <div className="filter-title">Theo danh mục</div>
            <div className="filter-cat-list">
              <button
                type="button"
                className={`filter-cat-btn ${!categoryId ? "active" : ""}`}
                onClick={() => updateParams({ categoryId: "" })}
              >
                <span>Tất cả danh mục</span>
              </button>
              {categories?.map((root) => (
                <div key={root.id}>
                  <button
                    type="button"
                    className={`filter-cat-btn ${String(root.id) === categoryId ? "active" : ""}`}
                    onClick={() => updateParams({ categoryId: root.id })}
                  >
                    <span>{root.name}</span>
                  </button>
                  {root.children?.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      className={`filter-cat-btn filter-cat-sub ${String(child.id) === categoryId ? "active" : ""}`}
                      onClick={() => updateParams({ categoryId: child.id })}
                    >
                      <span>{child.name}</span>
                      <span className="muted" style={{ fontSize: 12 }}>{child.productCount}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Khoảng giá */}
          <form className="filter-group" onSubmit={applyPriceRange}>
            <div className="filter-title">Khoảng giá (₫)</div>
            <div className="price-inputs">
              <div>
                <label htmlFor="search-min-price" className="muted" style={{ fontSize: 12 }}>Từ</label>
                <input
                  id="search-min-price"
                  type="number"
                  min="0"
                  step="1000"
                  className="input"
                  placeholder="0"
                  value={minPriceInput}
                  onChange={(e) => setMinPriceInput(e.target.value)}
                />
              </div>
              <span className="muted" style={{ paddingTop: 18 }}>–</span>
              <div>
                <label htmlFor="search-max-price" className="muted" style={{ fontSize: 12 }}>Đến</label>
                <input
                  id="search-max-price"
                  type="number"
                  min="0"
                  step="1000"
                  className="input"
                  placeholder="Tối đa"
                  value={maxPriceInput}
                  onChange={(e) => setMaxPriceInput(e.target.value)}
                />
              </div>
            </div>
            {priceError && <div className="field-error">{priceError}</div>}
            <button type="submit" className="btn btn-primary btn-sm btn-block">Áp dụng khoảng giá</button>
            <div className="price-presets">
              {PRICE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => updateParams({ minPrice: preset.min, maxPrice: preset.max })}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </form>

          {/* Đánh giá */}
          <div className="filter-group">
            <div className="filter-title">Đánh giá</div>
            <div className="rating-options">
              {[5, 4, 3].map((stars) => (
                <button
                  key={stars}
                  type="button"
                  className={`rating-btn ${Number(minRating) === stars ? "active" : ""}`}
                  onClick={() => updateParams({ minRating: Number(minRating) === stars ? "" : stars })}
                >
                  <Rating value={stars} size={13} />
                  <span>{stars === 5 ? "5 sao" : `từ ${stars} sao`}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Tình trạng hàng */}
          <div className="filter-group">
            <div className="filter-title">Tình trạng kho</div>
            <label htmlFor="search-in-stock" className="row" style={{ cursor: "pointer" }}>
              <input
                id="search-in-stock"
                type="checkbox"
                checked={inStock}
                onChange={(e) => updateParams({ inStock: e.target.checked ? "1" : "" })}
              />
              <span>Chỉ hiện sản phẩm còn hàng</span>
            </label>
          </div>
        </aside>

        {/* Nội dung kết quả bên phải */}
        <div className="search-main">
          <div className="card sort-bar">
            <div>
              {q ? (
                <span>
                  Kết quả tìm kiếm cho <strong>“{q}”</strong>
                  {shopId && <> trong <strong>{shopName || `Shop #${shopId}`}</strong></>}
                </span>
              ) : shopId ? (
                <span>
                  Sản phẩm của <strong>{shopName || `Shop #${shopId}`}</strong>
                </span>
              ) : (
                <strong>Tất cả sản phẩm</strong>
              )}
              {data && (
                <span className="muted" style={{ marginLeft: 8 }}>
                  ({formatNumber(data.total)} sản phẩm)
                </span>
              )}
            </div>
            <span className="spacer" />
            <div className="row">
              <span className="muted" style={{ fontSize: 13 }}>Sắp xếp theo:</span>
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn btn-sm ${sort === opt.value ? "btn-primary" : ""}`}
                  onClick={() => updateParams({ sort: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {hasFilters && (
            <div className="active-filters">
              <span className="muted" style={{ fontSize: 13 }}>Đang lọc:</span>
              {(minPrice || maxPrice) && (
                <span className="badge badge-brand">
                  Giá: {minPrice ? formatVND(minPrice) : "0 ₫"} – {maxPrice ? formatVND(maxPrice) : "∞"}
                </span>
              )}
              {minRating && <span className="badge badge-brand">Từ {minRating} ★</span>}
              {inStock && <span className="badge badge-success">Còn hàng</span>}
            </div>
          )}

          {loading && <ProductGridSkeleton count={12} />}
          {error && <ErrorBox error={error} onRetry={reload} />}
          {data && data.items.length === 0 && (
            <EmptyState
              title="Không tìm thấy sản phẩm phù hợp"
              description="Hãy thử từ khóa khác hoặc xóa bớt các điều kiện lọc."
              action={
                hasFilters && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={clearAllFilters}>
                    Xóa bộ lọc
                  </button>
                )
              }
            />
          )}
          {data && data.items.length > 0 && (
            <>
              <div className="grid-products">
                {data.items.map((p) => (
                  <ProductCard key={p.productId} product={p} />
                ))}
              </div>
              <Pagination
                page={data.page}
                totalPages={data.totalPages}
                onChange={(nextPage) => updateParams({ page: nextPage })}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
