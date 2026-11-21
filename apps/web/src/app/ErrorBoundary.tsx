/**
 * Catches a screen that throws while rendering (most often its code chunk failing to load) and
 * shows a short message with Reload, instead of React unmounting the whole page. A new `resetKey`
 * (the route) clears it, so moving to another tab tries again.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { PrimaryButton } from '../design/components';
import { OfflineIcon } from '../design/icons';

interface Props {
  children: ReactNode;
  resetKey?: string;
}

interface State {
  failed: boolean;
  key: string | undefined;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="center-screen" role="alert">
        <div className="unavailable">
          <OfflineIcon size={44} />
          <h1>Something went wrong</h1>
          <p>Reload to try again.</p>
          <PrimaryButton onClick={() => location.reload()}>Reload</PrimaryButton>
        </div>
      </div>
    );
  }
}
