import { useEffect, useState, useCallback } from 'react'

interface WebcamControlProps {
  enabled: boolean
  deviceId: string
  onToggle: (enabled: boolean) => void
  onDeviceChange: (deviceId: string) => void
  disabled: boolean
}

export default function WebcamControl({
  enabled,
  deviceId,
  onToggle,
  onDeviceChange,
  disabled,
}: WebcamControlProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [permError, setPermError] = useState<string | null>(null)

  const loadCameras = useCallback(async (requestPermIfNeeded = false) => {
    setPermError(null)
    try {
      let list = await navigator.mediaDevices.enumerateDevices()
      let cams = list.filter((d) => d.kind === 'videoinput')

      // Labels are empty until camera permission has been granted once
      if (requestPermIfNeeded && (cams.length === 0 || cams.every((c) => !c.label))) {
        const tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        tempStream.getTracks().forEach((t) => t.stop())
        list = await navigator.mediaDevices.enumerateDevices()
        cams = list.filter((d) => d.kind === 'videoinput')
      }

      setDevices(cams)
      if (!deviceId && cams.length > 0) {
        onDeviceChange(cams[0].deviceId)
      }
    } catch (err) {
      setPermError(err instanceof Error ? err.message : 'Camera access denied')
      onToggle(false)
    }
  }, [deviceId, onDeviceChange, onToggle])

  useEffect(() => {
    loadCameras(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleToggle = async () => {
    const next = !enabled
    onToggle(next)
    if (next) {
      await loadCameras(true)
    }
  }

  return (
    <div className={`apple-inset-group divide-y divide-white/[0.06] ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors ${
              enabled ? 'bg-[#30D158]/15 text-[#30D158]' : 'bg-[#2C2C2E] text-[#EBEBF5]/45'
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <p className="text-[13px] font-medium text-[#F5F5F7]">Webcam Overlay</p>
            <p className="text-[11px] text-[#EBEBF5]/45">
              {permError
                ? permError
                : enabled
                ? 'Recording camera bubble track'
                : 'Off (screen only)'}
            </p>
          </div>
        </div>

        <button
          role="switch"
          aria-checked={enabled}
          disabled={disabled}
          onClick={handleToggle}
          className={`toggle ${enabled ? 'bg-[#30D158]' : 'bg-[#3A3A3C]'}`}
        >
          <span className={`toggle-thumb ${enabled ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>
      </div>

      {enabled && (
        <div className="px-4 py-2.5 flex items-center gap-2.5 bg-white/[0.02]">
          <span className="text-xs text-[#EBEBF5]/55 shrink-0">Camera:</span>
          <select
            value={deviceId}
            disabled={disabled || devices.length === 0}
            onChange={(e) => onDeviceChange(e.target.value)}
            className="flex-1 bg-[#161618] border border-white/[0.08] rounded-[8px] px-2.5 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF]"
          >
            {devices.length === 0 ? (
              <option value="">No cameras detected</option>
            ) : (
              devices.map((cam, idx) => (
                <option key={cam.deviceId || idx} value={cam.deviceId}>
                  {cam.label || `Camera ${idx + 1}`}
                </option>
              ))
            )}
          </select>
        </div>
      )}
    </div>
  )
}
