import { Component, type ErrorInfo, type ReactNode } from 'react';
import type { RunController, RunSaveStatus } from '../application/RunController';
import { Button, Card } from './kit';
import css from './ScreenErrorBoundary.module.css';

type SaveController = Pick<RunController, 'getSaveStatus' | 'subscribe'>;

interface Props {
  resetKey: string;
  controller?: SaveController | null;
  onRetry?(): void;
  onGoHome(): void;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: unknown;
  saveStatus: RunSaveStatus;
}

const CHUNK_ERROR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|dynamically imported module|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return CHUNK_ERROR_RE.test(msg);
}

export class ScreenErrorBoundary extends Component<Props, State> {
  private unsubscribeSave: (() => void) | null = null;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      saveStatus: props.controller?.getSaveStatus() ?? 'untracked',
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { hasError: true, error };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    void error;
    void info;
    this.syncSaveSubscription();
  }

  override componentDidMount(): void {
    this.syncSaveSubscription();
  }

  override componentDidUpdate(prevProps: Props): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({
        hasError: false,
        error: null,
        saveStatus: this.props.controller?.getSaveStatus() ?? 'untracked',
      });
    }
    if (prevProps.controller !== this.props.controller) {
      this.syncSaveSubscription();
    }
  }

  override componentWillUnmount(): void {
    this.unsubscribeSave?.();
    this.unsubscribeSave = null;
  }

  private syncSaveSubscription() {
    this.unsubscribeSave?.();
    this.unsubscribeSave = null;
    const { controller } = this.props;
    if (!controller) return;
    const nextStatus = controller.getSaveStatus();
    if (this.state.saveStatus !== nextStatus) {
      this.setState({ saveStatus: nextStatus });
    }
    this.unsubscribeSave = controller.subscribe(() => {
      const latest = controller.getSaveStatus();
      if (this.state.saveStatus !== latest) {
        this.setState({ saveStatus: latest });
      }
    });
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
    this.props.onRetry?.();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    this.props.onGoHome();
  };

  override render() {
    if (!this.state.hasError) return this.props.children;
    const chunkError = isChunkLoadError(this.state.error);
    const saving = this.state.saveStatus === 'saving';
    const savedDone = this.state.saveStatus === 'saved' || this.state.saveStatus === 'synced' || this.state.saveStatus === 'pending';

    return (
      <main className={css.wrap}>
        <Card as="section" className={css.card} role="alert" aria-live="assertive">
          <h1 className={css.title}>화면을 불러오지 못했어요</h1>
          <p className={css.body}>
            {chunkError
              ? '새 버전이 올라와 화면을 다시 불러와야 해요.'
              : '잠시 뒤 다시 시도하거나 홈으로 돌아가 주세요.'}
          </p>
          {saving && (
            <p className={css.saveNote} role="status">
              기록을 저장하는 중이에요. 잠시만 기다려 주세요.
            </p>
          )}
          {!saving && savedDone && (
            <p className={css.saveNote} role="status">
              기록을 안전하게 저장했어요. 새로고침하면 새 화면이 열려요.
            </p>
          )}
          <div className={css.actions}>
            <Button variant="primary" onClick={this.handleRetry}>다시 시도</Button>
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => window.location.reload()}
            >
              새로고침
            </Button>
            <Button variant="ghost" disabled={saving} onClick={this.handleGoHome}>홈으로</Button>
          </div>
        </Card>
      </main>
    );
  }
}
