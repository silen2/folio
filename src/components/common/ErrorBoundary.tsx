import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[Folio] Unhandled UI render error:", error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const message = this.state.error.message || String(this.state.error);
    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "var(--bg-canvas, #f8fafc)",
          color: "var(--text-primary, #0f172a)",
          fontFamily: "var(--font-sans, system-ui, sans-serif)",
        }}
      >
        <div
          style={{
            width: "min(520px, 92vw)",
            padding: "24px",
            borderRadius: "14px",
            border: "1px solid var(--border-subtle, #e2e8f0)",
            background: "var(--bg-elevated, #ffffff)",
            boxShadow: "0 12px 32px rgba(15, 23, 42, 0.12)",
          }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: "17px", fontWeight: 650 }}>
            界面渲染发生异常 / Rendering Error
          </h2>
          <p
            style={{
              margin: "0 0 14px",
              fontSize: "13px",
              lineHeight: 1.55,
              color: "var(--text-secondary, #475569)",
            }}
          >
            Folio 已拦截本次未捕获异常以防止窗口白屏。你可以尝试恢复当前视图或重新加载应用。
          </p>
          <pre
            style={{
              margin: "0 0 16px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "var(--bg-surface, #f1f5f9)",
              fontSize: "12px",
              lineHeight: 1.45,
              overflow: "auto",
              maxHeight: "140px",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {message}
          </pre>
          <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                padding: "7px 14px",
                borderRadius: "8px",
                border: "1px solid var(--border-default, #cbd5e1)",
                background: "var(--bg-surface, #f8fafc)",
                color: "var(--text-primary, #0f172a)",
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              尝试恢复视图
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                padding: "7px 14px",
                borderRadius: "8px",
                border: "none",
                background: "var(--accent, #2563eb)",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 550,
                cursor: "pointer",
              }}
            >
              重新加载窗口
            </button>
          </div>
        </div>
      </div>
    );
  }
}
