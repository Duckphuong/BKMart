// TV2 — F3 · Sản phẩm theo danh mục (lấy cả danh mục con qua CONNECT BY)
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import { useFetch } from "../hooks/useFetch";
import { Loading, ErrorBox, EmptyState, ProductGridSkeleton } from "../components/States";
import Breadcrumb from "../components/Breadcrumb";
import ProductCard from "../components/ProductCard";
import Pagination from "../components/Pagination";
import { formatNumber } from "../utils/format";

const SORT_OPTIONS = [
  { value: "popular", label: "Phổ biến" },
  { value: "newest", label: "Mới nhất" },
  { value: "bestSelling", label: "Bán chạy" },
  { value: "priceAsc", label: "Giá tăng dần" },
  { value: "priceDesc", label: "Giá giảm dần" },
  { value: "ratingDesc", label: "Đánh giá cao" },
];

export default function CategoryPage() {
  const { slug } = useParams();
  const { data: cat, loading, error, reload } = useFetch(() => api.get(`/categories/${slug}`), [slug]);

  const [sort, setSort] = useState("popular");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minRating, setMinRating] = useState("");
  const [inStock, setInStock] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [slug, sort, minPrice, maxPrice, minRating, inStock]);

  const {
    data: productsData,
    loading: productsLoading,
    error: productsError,
    reload: reloadProducts,
  } = useFetch(
    () =>
      cat
        ? api.get("/products", {
            categoryId: cat.id,
            sort,
            minPrice: minPrice || undefined,
            maxPrice: maxPrice || undefined,
            minRating: minRating || undefined,
            inStock: inStock ? "1" : undefined,
            page,
            pageSize: 20,
          })
        : Promise.resolve(null),
    [cat?.id, sort, minPrice, maxPrice, minRating, inStock, page]
  );

  if (loading) return <div className="container page"><Loading /></div>;
  if (error) return <div className="container page"><ErrorBox error={error} onRetry={reload} /></div>;

  return (
    <div className="container page">
      <Breadcrumb
        items={[
          { label: "Trang chủ", to: "/" },
          ...cat.breadcrumb.map((b, i, arr) =>
            i === arr.length - 1 ? { label: b.name } : { label: b.name, to: `/categories/${b.slug}` }
          ),
        ]}
      />

      <div className="card">
        <div className="row" style={{ alignItems: "baseline", marginBottom: cat.children.length > 0 ? 12 : 0 }}>
          <h1 style={{ fontSize: 22 }}>{cat.name}</h1>
          <span className="muted">
            {productsData ? `${formatNumber(productsData.total)} sản phẩm đang bán` : `${cat.productCount} sản phẩm`}
          </span>
        </div>
        {cat.children.length > 0 && (
          <div className="row">
            {cat.children.map((c) => (
              <Link key={c.id} to={`/categories/${c.slug}`} className="btn btn-sm">
                {c.name} ({c.productCount})
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Thanh lọc nhanh & sắp xếp */}
      <div className="card row" style={{ gap: 12 }}>
        <div className="row">
          <span className="muted" style={{ fontSize: 13 }}>Sắp xếp:</span>
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`btn btn-sm ${sort === opt.value ? "btn-primary" : ""}`}
              onClick={() => setSort(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <div className="row">
          <label htmlFor="cat-min-rating" className="muted" style={{ fontSize: 13 }}>Sao:</label>
          <select
            id="cat-min-rating"
            className="input"
            style={{ width: 120, height: 30, fontSize: 13 }}
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="4">Từ 4 sao</option>
            <option value="3">Từ 3 sao</option>
          </select>
          <label htmlFor="cat-in-stock" className="row" style={{ fontSize: 13, cursor: "pointer" }}>
            <input
              id="cat-in-stock"
              type="checkbox"
              checked={inStock}
              onChange={(e) => setInStock(e.target.checked)}
            />
            <span>Còn hàng</span>
          </label>
        </div>
      </div>

      {productsLoading && <ProductGridSkeleton count={12} />}
      {productsError && <ErrorBox error={productsError} onRetry={reloadProducts} />}
      {productsData && productsData.items.length === 0 && (
        <EmptyState
          title="Chưa có sản phẩm phù hợp trong danh mục này"
          action={
            (minPrice || maxPrice || minRating || inStock) && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setMinPrice("");
                  setMaxPrice("");
                  setMinRating("");
                  setInStock(false);
                }}
              >
                Xóa bộ lọc
              </button>
            )
          }
        />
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
    </div>
  );
}
