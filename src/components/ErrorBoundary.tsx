import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'A apărut o eroare neașteptată în aplicație.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0B0F17] text-[#E6EAF2] p-6">
          <div className="max-w-lg w-full bg-[#0E1420] border border-[#1B2332] rounded-2xl p-6 space-y-4">
            <h1 className="text-xl font-semibold">Ceva nu a mers corect</h1>
            <p className="text-sm text-[#8A94A7] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#3B82F6] text-white text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Reîncarcă aplicația
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
