import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import FloatingHud from './components/FloatingHud'
import FloatingDock from './components/FloatingDock'
import SourcePickerOverlay from './components/SourcePickerOverlay'
import TeleprompterWindow from './components/TeleprompterWindow'
import AnnotationOverlay from './components/AnnotationOverlay'
import ErrorBoundary from './components/ErrorBoundary'
import { APP_NAME } from './constants/brand'
import { initWindowThemeSync } from './utils/libraryStore'
import './index.css'

initWindowThemeSync()

const windowMode =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('mode')
    : null

if (
  windowMode === 'hud' ||
  windowMode === 'dock' ||
  windowMode === 'picker' ||
  windowMode === 'teleprompter' ||
  windowMode === 'annotate'
) {
  document.documentElement.classList.add('hud-window')
}

function renderRootView() {
  if (windowMode === 'dock') return <FloatingDock />
  if (windowMode === 'picker') return <SourcePickerOverlay />
  if (windowMode === 'hud') return <FloatingHud />
  if (windowMode === 'teleprompter') return <TeleprompterWindow />
  if (windowMode === 'annotate') return <AnnotationOverlay />
  return <App />
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary title={`${APP_NAME} Runtime Error`}>{renderRootView()}</ErrorBoundary>
  </React.StrictMode>
)
