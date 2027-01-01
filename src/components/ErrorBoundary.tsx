import React from 'react';
import { RefreshCw } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Branded fallback error boundary for Kusumara Skin Studio.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Kusumara Skin Studio encountered an error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#121417] px-6 text-center text-[#e8ecf2]">
        <div className="flex max-w-md flex-col items-center gap-4 rounded-none border border-[#2b303a] bg-[#191c21] p-7 shadow-2xl">
          <BrandLogo variant="full" size={32} />
          <div className="space-y-1.5">
            <h1 className="font-[var(--font-display)] text-base font-semibold text-[#e8ecf2]">
              Something went wrong
            </h1>
            <p className="text-xs leading-relaxed text-[#98a2b1]">
              {this.state.message}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex h-8 items-center gap-1.5 rounded-none border border-[#a3e635] bg-[#84cc16] px-3.5 text-xs font-semibold text-[#0f1606] transition-colors hover:border-[#bef264] hover:bg-[#a3e635] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reload Kusumara</span>
          </button>
        </div>
      </div>
    );
  }
}
