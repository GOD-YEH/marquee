import { Component, type ErrorInfo, type ReactNode } from 'react';
import ErrorBox from './ErrorBox';

type Props = {
  children: ReactNode;
  /** What failed, e.g. "This screen couldn't be shown." */
  title: string;
  /** Class of the box the message sits in, so it clears the header (`page`) or fills the window (`boot`). */
  className: string;
  /** What Try Again does. By default it draws the children again. */
  onRetry?: () => void;
};

/**
 * Catches a crash while drawing part of the app. Without one, React unmounts everything and the
 * window goes blank; with one, a broken screen shows what went wrong and the header still works.
 */
export default class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className={this.props.className}>
        <ErrorBox
          title={this.props.title}
          detail={error.message}
          onRetry={this.props.onRetry ?? (() => this.setState({ error: null }))}
        />
      </div>
    );
  }
}
