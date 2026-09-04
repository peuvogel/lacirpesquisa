import { Component, type ErrorInfo, type ReactNode } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export interface AnalysisErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface AnalysisErrorBoundaryState {
  error: Error | null;
}

/** Keeps an unexpected statistical-engine failure inside the active module. */
export class AnalysisErrorBoundary extends Component<
  AnalysisErrorBoundaryProps,
  AnalysisErrorBoundaryState
> {
  state: AnalysisErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AnalysisErrorBoundaryState {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // React requires this lifecycle for render-error boundaries. Reporting is
    // deliberately left to the application's telemetry layer when introduced.
  }

  componentDidUpdate(previous: AnalysisErrorBoundaryProps) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <Alert variant="destructive" className="border-l-4">
        <AlertTitle className="text-base font-bold">
          Não foi possível concluir este cálculo
        </AlertTitle>
        <AlertDescription className="space-y-3 text-base">
          <p>Os dados e as configurações foram preservados. Tente novamente ou escolha outro teste.</p>
          <Button type="button" variant="outline" onClick={this.reset}>
            Tentar novamente
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
}
