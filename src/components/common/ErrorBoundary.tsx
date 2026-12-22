import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackDescription?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('AeroNexus ErrorBoundary:', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="anx-panel rounded-xl p-6 lg:p-8 flex flex-col items-start gap-3">
          <div className="flex items-center gap-2.5 text-[#FF5268]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h2 className="text-base font-semibold text-[#F4F7FC]">
              {this.props.fallbackTitle || 'Display module encountered an issue'}
            </h2>
          </div>
          <p className="text-sm text-[#91A0B5] max-w-xl">
            {this.props.fallbackDescription || this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2785FF] hover:bg-[#3B92FF] text-[#050C17] text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload Module</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
