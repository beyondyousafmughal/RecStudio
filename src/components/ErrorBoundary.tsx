import React from 'react'
import { APP_NAME } from '../constants/brand'

interface ErrorBoundaryProps {
  children: React.ReactNode
  title?: string
  onBack?: () => void
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  componentStack: string | null
}

export default class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
    }
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[${APP_NAME} ErrorBoundary]`, error, info.componentStack)
    this.setState({ componentStack: info.componentStack ?? null })
  }

  handleBackToRecorder = () => {
    this.setState({ hasError: false, error: null, componentStack: null })
    if (this.props.onBack) {
      this.props.onBack()
    } else {
      window.dispatchEvent(new CustomEvent('recstudio:back-to-recorder'))
      try {
        window.electronAPI?.setMode?.('recorder')
      } catch {
        // ignore
      }
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    const message = this.state.error?.message || 'An unexpected rendering error occurred.'
    const stack = this.state.error?.stack || this.state.componentStack || ''

    return (
      <div className="studio-light-root min-h-screen w-screen flex items-center justify-center p-6 bg-surface-900 text-slate-100">
        <div className="w-full max-w-lg glass rounded-2xl p-6 border border-red-500/30 bg-surface-800/90 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86l-8.4 14.54A1 1 0 002.75 20h18.5a1 1 0 00.86-1.6l-8.4-14.54a1 1 0 00-1.72 0z" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-red-400">
                {this.props.title ?? 'Something went wrong'}
              </h2>
              <p className="text-xs text-slate-300 mt-1 break-words">{message}</p>
            </div>
          </div>

          {stack && (
            <pre className="text-[11px] font-mono text-slate-400 bg-surface-900/90 border border-white/5 rounded-xl p-3 max-h-48 overflow-auto whitespace-pre-wrap break-words">
              {stack}
            </pre>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-surface-700/70 hover:bg-surface-700 border border-white/10 transition-colors"
            >
              Reload App
            </button>
            <button
              onClick={this.handleBackToRecorder}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-brand-600 hover:bg-brand-500 transition-colors"
            >
              Back to Recorder
            </button>
          </div>
        </div>
      </div>
    )
  }
}
