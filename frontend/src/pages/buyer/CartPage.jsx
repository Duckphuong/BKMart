import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import { EmptyState, ErrorBox, Loading } from "../../components/States";
import { useToast } from "../../components/Toast";
import { useFetch } from "../../hooks/useFetch";
import { formatVND } from "../../utils/format";

const cartCount = (cart) => Number(cart?.summary?.itemCount) || 0;

function announceCart(cart) {
  window.dispatchEvent(new CustomEvent("bkmart:cart-updated", {
    detail: { count: cartCount(cart) },
  }));
}

function QuantityControl({ item, sellable, busy, onChange }) {
  const canDecrease = sellable && item.stock > 0 && item.quantity > 1;
  const canIncrease = item.available && item.quantity < Math.min(item.stock, 999);

  return (
    <div className="cart-quantity" aria-label={`Số lượng ${item.name}`}>
      <button
        type="button"
        aria-label={`Giảm số lượng ${item.name}`}
        disabled={busy || !canDecrease}
        onClick={() => onChange(Math.min(item.quantity - 1, item.stock, 999))}
      >
        −
      </button>
      <output aria-live="polite">{item.quantity}</output>
      <button
        type="button"
        aria-label={`Tăng số lượng ${item.name}`}
        disabled={busy || !canIncrease}
        onClick={() => onChange(item.quantity + 1)}
      >
        +
      </button>
    </div>
  );
}

export default function CartPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch(() => api.get("/cart"), []);
  const [cart, setCart] = useState(null);
  const [busy, setBusy] = useState("");
  const controlsDisabled = loading || Boolean(busy);

  useEffect(() => {
    if (!data) return;
    setCart(data);
    announceCart(data);
  }, [data]);

  const shops = cart?.shops || [];
  const allItems = useMemo(() => shops.flatMap((shop) => shop.items || []), [shops]);
  const selectedItems = useMemo(
    () => allItems.filter((item) => item.selected && item.available && item.quantity <= item.stock),
    [allItems],
  );
  const selectedTotal = selectedItems.reduce(
    (sum, item) => sum + Number(item.subtotal ?? Number(item.price) * item.quantity),
    0,
  );

  const acceptCart = (next) => {
    setCart(next);
    announceCart(next);
  };

  const patchItem = async (productId, body, successMessage) => {
    if (controlsDisabled) return null;
    setBusy(String(productId));
    try {
      const next = await api.patch(`/cart/items/${productId}`, body);
      acceptCart(next);
      if (successMessage) toast.success(successMessage);
      return next;
    } catch (err) {
      toast.error(err.message);
      return null;
    } finally {
      setBusy("");
    }
  };

  const toggleShop = async (shop, selected) => {
    if (controlsDisabled) return;
    const targets = (shop.items || []).filter((item) => item.available && item.selected !== selected);
    if (!targets.length) return;

    setBusy(`shop-${shop.shopId}`);
    try {
      let next = cart;
      // Chạy tuần tự để response cuối luôn chứa đầy đủ các thay đổi trước đó.
      for (const item of targets) {
        next = await api.patch(`/cart/items/${item.productId}`, { selected });
      }
      acceptCart(next);
      toast.success("Đã cập nhật lựa chọn");
    } catch (err) {
      toast.error(err.message);
      reload();
    } finally {
      setBusy("");
    }
  };

  const removeItem = async (item) => {
    if (controlsDisabled) return;
    if (!window.confirm(`Xóa “${item.name}” khỏi giỏ hàng?`)) return;
    setBusy(String(item.productId));
    try {
      await api.del(`/cart/items/${item.productId}`);
      window.dispatchEvent(new CustomEvent("bkmart:cart-updated", {
        detail: { count: Math.max(0, cartCount(cart) - item.quantity) },
      }));
      toast.success("Đã xóa sản phẩm khỏi giỏ hàng");
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy("");
    }
  };

  const checkout = () => {
    if (controlsDisabled || !selectedItems.length) return;
    navigate("/checkout", { state: { productIds: selectedItems.map((item) => item.productId) } });
  };

  if (loading && !cart) {
    return <div className="container page"><Loading text="Đang tải giỏ hàng..." /></div>;
  }

  if (error && !cart) {
    return <div className="container page"><ErrorBox error={error} onRetry={reload} /></div>;
  }

  if (cart && allItems.length === 0) {
    return (
      <div className="container page">
        <h1>Giỏ hàng</h1>
        <EmptyState
          title="Giỏ hàng đang trống"
          description="Hãy khám phá sản phẩm và thêm món bạn yêu thích."
          action={<Link className="btn btn-primary" to="/">Tiếp tục mua sắm</Link>}
        />
      </div>
    );
  }

  return (
    <div className="container page cart-page">
      <style>{`
        .cart-page { padding-bottom: 110px; }
        .cart-heading { display: flex; align-items: baseline; gap: 10px; }
        .cart-shop { padding: 0; overflow: hidden; }
        .cart-shop-head { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid var(--border); font-weight: 600; }
        .cart-check { width: 18px; height: 18px; accent-color: var(--brand); cursor: pointer; flex: none; }
        .cart-item { display: grid; grid-template-columns: auto minmax(240px, 1fr) 130px 130px auto; align-items: center; gap: 18px; padding: 16px 18px; border-bottom: 1px solid var(--border); }
        .cart-item:last-child { border-bottom: 0; }
        .cart-product { min-width: 0; display: flex; align-items: center; gap: 12px; }
        .cart-product img { width: 76px; height: 76px; object-fit: cover; border-radius: var(--radius); background: var(--bg); flex: none; }
        .cart-product-name { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-weight: 500; }
        .cart-product-name:hover { color: var(--brand); }
        .cart-stock { margin-top: 4px; font-size: 12.5px; }
        .cart-unavailable { color: var(--danger); font-size: 12.5px; margin-top: 4px; }
        .cart-quantity { display: inline-grid; grid-template-columns: 34px 42px 34px; height: 34px; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
        .cart-quantity button { border: 0; background: var(--surface); cursor: pointer; font-size: 18px; }
        .cart-quantity button:hover:not(:disabled) { background: var(--brand-soft); color: var(--brand); }
        .cart-quantity button:disabled { opacity: .45; cursor: not-allowed; }
        .cart-quantity output { display: grid; place-items: center; border-inline: 1px solid var(--border); font-variant-numeric: tabular-nums; }
        .cart-line-total { text-align: right; }
        .cart-summary { position: sticky; bottom: 0; z-index: 20; display: flex; align-items: center; gap: 16px; box-shadow: var(--shadow-hover); }
        .cart-summary-total { text-align: right; }
        .cart-summary-total strong { display: block; color: var(--accent); font-size: 22px; }
        @media (max-width: 760px) {
          .cart-item { grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; }
          .cart-product { grid-column: 2 / 4; }
          .cart-unit-price { grid-column: 2; }
          .cart-quantity { grid-column: 3; }
          .cart-line-total { grid-column: 2 / 4; display: flex; align-items: center; justify-content: space-between; }
          .cart-summary { flex-wrap: wrap; }
          .cart-summary .spacer { display: none; }
          .cart-summary-total { flex: 1; text-align: left; }
        }
        @media (max-width: 430px) {
          .cart-product img { width: 62px; height: 62px; }
          .cart-item { padding-inline: 12px; }
          .cart-summary { margin-inline: -16px; border-radius: 0; }
        }
      `}</style>

      <div className="cart-heading">
        <h1>Giỏ hàng</h1>
        <span className="muted">{cart?.summary?.distinctItemCount ?? allItems.length} sản phẩm</span>
      </div>

      {loading && <Loading text="Đang cập nhật giỏ hàng..." />}
      {error && <ErrorBox error={error} onRetry={controlsDisabled ? undefined : reload} />}

      {shops.map((shop) => {
        const selectable = (shop.items || []).filter((item) => item.available);
        const checked = selectable.length > 0 && selectable.every((item) => item.selected);
        const indeterminate = selectable.some((item) => item.selected) && !checked;

        return (
          <section className="card cart-shop" key={shop.shopId} aria-labelledby={`shop-${shop.shopId}`}>
            <div className="cart-shop-head">
              <input
                className="cart-check"
                type="checkbox"
                checked={checked}
                ref={(node) => { if (node) node.indeterminate = indeterminate; }}
                disabled={!selectable.length || controlsDisabled}
                onChange={(event) => toggleShop(shop, event.target.checked)}
                aria-label={`Chọn tất cả sản phẩm của ${shop.shopName}`}
              />
              <span id={`shop-${shop.shopId}`}>{shop.shopName}</span>
            </div>

            {(shop.items || []).map((item) => {
              return (
                <div className="cart-item" key={item.productId}>
                  <input
                    className="cart-check"
                    type="checkbox"
                    checked={Boolean(item.selected && item.available)}
                    disabled={!item.available || controlsDisabled}
                    onChange={(event) => patchItem(item.productId, { selected: event.target.checked }, "Đã cập nhật lựa chọn")}
                    aria-label={`Chọn ${item.name}`}
                  />

                  <div className="cart-product">
                    <img src={item.thumbnailUrl || "/favicon.svg"} alt="" loading="lazy" />
                    <div>
                      <Link className="cart-product-name" to={`/products/${item.productId}`}>{item.name}</Link>
                      {item.available ? (
                        <div className="muted cart-stock">Còn {item.stock} sản phẩm</div>
                      ) : (
                        <div className="cart-unavailable">{item.unavailableReason || "Sản phẩm hiện không còn bán"}</div>
                      )}
                    </div>
                  </div>

                  <div className="price cart-unit-price">{formatVND(item.price)}</div>
                  <QuantityControl
                    item={item}
                    sellable={item.productStatus === "ACTIVE" && shop.shopStatus === "ACTIVE"}
                    busy={controlsDisabled}
                    onChange={(quantity) => patchItem(item.productId, { quantity }, "Đã cập nhật số lượng")}
                  />
                  <div className="cart-line-total">
                    <div className="price">{formatVND(item.subtotal ?? Number(item.price) * item.quantity)}</div>
                    <button
                      className="btn btn-sm btn-danger cart-remove"
                      type="button"
                      disabled={controlsDisabled}
                      onClick={() => removeItem(item)}
                    >
                      Xóa
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      <div className="card cart-summary" aria-live="polite">
        <span>Đã chọn {selectedItems.length} sản phẩm</span>
        <span className="spacer" />
        <div className="cart-summary-total">
          <span className="muted">Tổng thanh toán</span>
          <strong>{formatVND(selectedTotal)}</strong>
        </div>
        <button
          className="btn btn-accent"
          type="button"
          disabled={!selectedItems.length || controlsDisabled}
          onClick={checkout}
        >
          Mua hàng
        </button>
      </div>
    </div>
  );
}
