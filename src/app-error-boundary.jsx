import React from 'react';

export class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // Keep diagnostics in the browser console; never expose internals to users.
    console.error('Education ERP UI error', error, info?.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-error-screen" role="alert">
          <div className="brand-mark dark">GS<span>+</span>VA</div>
          <h1>We hit an unexpected error.</h1>
          <p>Your saved records have not been changed by this screen error. Reload the workspace to continue.</p>
          <button className="primary" type="button" onClick={() => window.location.reload()}>Reload workspace</button>
        </main>
      );
    }
    return this.props.children;
  }
}
