import React from 'react';
import {getTranslations, loadInitialLocale} from '../i18n/I18nContext';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false};
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return {hasError: true};
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Littoral UI error boundary caught an error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const t = getTranslations(loadInitialLocale());
      return (
        <div
          className="coastal-backdrop min-h-screen flex items-center justify-center p-6"
          role="alert"
        >
          <div className="surface-panel max-w-md w-full rounded-3xl p-6 text-center space-y-4">
            <h1 className="font-display text-2xl font-medium tracking-tight">
              {t.errorBoundary.title}
            </h1>
            <p className="text-sm leading-relaxed" style={{color: 'var(--text-muted)'}}>
              {t.errorBoundary.description}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold transition-transform active:scale-[0.98] cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-contrast)',
              }}
            >
              {t.errorBoundary.reloadButton}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
