interface SavedBannerProps {
  result: {
    videoPath: string
    eventsPath: string
    camPath?: string | null
    folder: string
  }
  onOpenEditor: () => void
}

export default function SavedBanner({ result, onOpenEditor }: SavedBannerProps) {
  const handleOpen = () => {
    window.electronAPI.openFolder(result.folder)
  }

  const videoName = result.videoPath.split(/[\\/]/).pop() ?? result.videoPath
  const eventsName = result.eventsPath.split(/[\\/]/).pop() ?? result.eventsPath
  const camName = result.camPath ? result.camPath.split(/[\\/]/).pop() : null

  return (
    <div className="apple-inset-group p-4 border-[#30D158]/25 bg-[#30D158]/[0.06] animate-slide-up">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-[8px] bg-[#30D158]/15 text-[#30D158] flex items-center justify-center shrink-0 mt-0.5">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-[#30D158]">
            Saved to <span className="font-mono text-xs text-[#F5F5F7]/80 break-all">{result.folder}</span>
          </p>
          <div className="mt-1.5 space-y-0.5">
            <p className="text-xs text-[#EBEBF5]/60 truncate" title={result.videoPath}>
              <span className="text-[#EBEBF5]/35">Video: </span>{videoName}
            </p>
            <p className="text-xs text-[#EBEBF5]/60 truncate" title={result.eventsPath}>
              <span className="text-[#EBEBF5]/35">Events: </span>{eventsName}
            </p>
            {camName && (
              <p className="text-xs text-[#EBEBF5]/60 truncate" title={result.camPath ?? undefined}>
                <span className="text-[#EBEBF5]/35">Webcam: </span>{camName}
              </p>
            )}
          </div>

          <div className="mt-3 flex items-center gap-2.5 flex-wrap">
            <button
              onClick={onOpenEditor}
              className="px-3 py-1.5 rounded-[8px] bg-[#0A84FF] hover:bg-[#1E8EFF] active:scale-[0.98] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              Open in Editor
            </button>

            <button
              onClick={handleOpen}
              className="px-2.5 py-1.5 rounded-[8px] text-xs font-medium text-[#0A84FF] hover:bg-white/[0.06] active:scale-[0.98] flex items-center gap-1 transition-all"
            >
              Open in Explorer
              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
