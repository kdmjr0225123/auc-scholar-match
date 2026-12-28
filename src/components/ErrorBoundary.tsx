import { Component, ErrorInfo, ReactNode } from 'react';
import { captureError } from '@/lib/monitoring';
import '@/styles/elevaid.css';

interface Props { children: ReactNode; }
interface State { hasError: boolean; error?: Error; }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    captureError(error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="ev-reset ev-shell-light ev-message">
          <h1>Something went wrong.</h1>
          <p>This page didn't load. Check your connection and try again.</p>
          <button
            className="ev-btn ev-btn-dark"
            onClick={() => { this.setState({ hasError: false }); window.location.reload(); }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
