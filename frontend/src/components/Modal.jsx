// Hộp thoại dùng chung.
//   <Modal open={open} title="Sửa danh mục" onClose={() => setOpen(false)} footer={<button ...>Lưu</button>}>...</Modal>
//
// Xác nhận trước thao tác nguy hiểm (xóa, hủy đơn, khóa shop):
//   const confirm = useConfirm();
//   if (!(await confirm({ title: "Xóa sản phẩm?", message: "Không thể hoàn tác.", confirmText: "Xóa", danger: true }))) return;
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import "./Modal.css";

export default function Modal({ open, title, onClose, children, footer, width = 520 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector("input, select, textarea, button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="modal-x" onClick={onClose} aria-label="Đóng">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const confirm = useCallback((opts) => new Promise((resolve) => setState({ ...opts, resolve })), []);
  const close = (ok) => { state?.resolve(ok); setState(null); };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal open={!!state} title={state?.title || "Xác nhận"} onClose={() => close(false)} width={420}
        footer={<>
          <button className="btn" onClick={() => close(false)}>{state?.cancelText || "Hủy"}</button>
          <button className={`btn ${state?.danger ? "btn-danger-solid" : "btn-primary"}`} onClick={() => close(true)}>{state?.confirmText || "Đồng ý"}</button>
        </>}>
        <p style={{ margin: 0 }}>{state?.message}</p>
      </Modal>
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext);
