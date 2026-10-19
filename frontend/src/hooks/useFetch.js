// Gọi API GET kèm trạng thái loading/error, tự gọi lại khi deps đổi.
//
//   const { data, loading, error, reload } = useFetch(() => api.get("/categories"), []);
//   const { data } = useFetch(() => api.get("/products", { q, page }), [q, page]);
//
// Trả về fetcher = null để tạm không gọi (vd chưa có id).
import { useCallback, useEffect, useState } from "react";

export function useFetch(fetcher, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const promise = fetcher?.();
    if (!promise) return setState({ data: null, loading: false, error: null });
    setState((s) => ({ ...s, loading: true, error: null }));
    promise
      .then((data) => !cancelled && setState({ data, loading: false, error: null }))
      .catch((error) => !cancelled && setState({ data: null, loading: false, error }));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
