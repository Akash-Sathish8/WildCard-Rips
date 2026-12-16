/**
 * Catches a screen that throws while rendering (most often its code chunk failing to load) and
 * shows a short message with Reload, instead of React unmounting the whole page. A new `resetKey`
 * (the route) clears it, so moving to another tab tries again. Offline, it says so and reloads by
 * itself when the connection comes back (React keeps a failed chunk failed, so a reload is the
 * only real retry). Online, it tells the API (POST /client/problems), so ops hear about the crash.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { PrimaryButton } from '../design/components';
import { OfflineIcon } from '../design/icons';
import { reportCrash } from './problems';

interface Props {
  children: ReactNode;
  resetKey?: string;
}

interface State {
  failed: boolean;
  key: string | undefined;
  offline: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, key: this.props.resetKey, offline: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true, offline: typeof navigator !== 'undefined' && navigator.onLine === false };
  }

  private readonly online = () => {
    if (this.state.failed && this.state.offline) location.reload();
  };

  override componentDidMount() {
    window.addEventListener('online', this.online);
  }

  override componentWillUnmount() {
    window.removeEventListener('online', this.online);
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { failed: false, offline: false, key: props.resetKey };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
    // Nobody on our side would know otherwise (offline is left out: that's the connection's).
    reportCrash(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="center-screen" role="alert">
        <div className="unavailable">
          {this.state.offline && <OfflineIcon size={44} />}
          <h1>{this.state.offline ? 'You’re offline' : 'Something went wrong'}</h1>
          <p>{this.state.offline ? 'This opens by itself when you’re back online.' : 'Reload to try again.'}</p>
          {/* Offline, Reload only lands on the browser's own error page (chaos-13). */}
          {!this.state.offline && <PrimaryButton onClick={() => location.reload()}>Reload</PrimaryButton>}
        </div>
      </div>
    );
  }
}
