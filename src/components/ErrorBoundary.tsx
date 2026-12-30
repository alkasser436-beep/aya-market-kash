import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('App ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0B1117] p-6">
          <div className="max-w-md w-full rounded-xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#121A24] p-6 text-center space-y-4 shadow-lg">
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              حدث خطأ غير متوقع
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              بياناتك المحلية محفوظة بأمان. اضغط إعادة تحميل لمتابعة العمل.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              إعادة التحميل
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
