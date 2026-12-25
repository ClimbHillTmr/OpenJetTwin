import React from 'react';
import type { Language } from '../utils/themeAndI18n.ts';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  lang?: Language;
  sectionLabel?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[OpenJetTwin ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const zh = (this.props.lang ?? 'zh') === 'zh';
    const section = this.props.sectionLabel;
    const message = this.state.error.message || (zh ? '未知渲染异常' : 'Unexpected render error');

    return (
      <div
        role="alert"
        className="w-full h-full min-h-[220px] flex items-center justify-center p-6"
        style={{
          backgroundColor: 'var(--bg)',
          color: 'var(--ink)',
        }}
      >
        <div
          className="max-w-lg w-full rounded-lg border p-5 space-y-3"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--alert-border, var(--line))',
          }}
        >
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--alert, #b4343b)' }}>
              {zh
                ? section
                  ? `${section} 渲染异常已隔离`
                  : 'OpenJetTwin 视图渲染异常'
                : section
                  ? `${section} encountered a render error`
                  : 'OpenJetTwin encountered a render error'}
            </h2>
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {zh
                ? '安全边界已拦截此次异常以避免整页白屏。您可以尝试重置当前视图或重新加载页面。'
                : 'The error boundary isolated this failure to prevent a blank screen. You can retry resetting this view or reload the page.'}
            </p>
          </div>

          <pre
            className="text-[11.5px] leading-snug rounded p-2.5 overflow-x-auto whitespace-pre-wrap break-words"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              color: 'var(--ink-secondary)',
            }}
          >
            {message}
          </pre>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="ojt-btn ojt-btn-primary !px-3 !py-1.5"
            >
              {zh ? '重试 / 重置视图' : 'Reset view'}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="ojt-btn !px-3 !py-1.5"
            >
              {zh ? '刷新页面' : 'Reload page'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
