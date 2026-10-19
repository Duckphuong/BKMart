// Bắt lỗi render của bất kỳ trang nào, hiện thông báo thay vì trắng trang.
import { Component } from "react";

export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="container page">
        <div className="card" role="alert">
          <h1 style={{ fontSize: 20, color: "var(--danger)" }}>Trang gặp lỗi khi hiển thị</h1>
          <p className="muted">{String(this.state.error.message || this.state.error)}</p>
          <div className="row">
            <button className="btn" onClick={() => this.setState({ error: null })}>Thử lại</button>
            <a className="btn btn-primary" href="/">Về trang chủ</a>
          </div>
        </div>
      </div>
    );
  }
}
