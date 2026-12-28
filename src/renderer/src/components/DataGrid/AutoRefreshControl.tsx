import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Pause, RefreshCw } from 'lucide-react'
import { AUTO_REFRESH_PRESETS } from '../../hooks/useAutoRefresh'

export interface AutoRefreshControlProps {
  enabled: boolean
  intervalMs: number
  remainingMs: number
  progressPercent: number
  lastRefreshedAt: Date | null
  isPaused: boolean
  isFetching?: boolean
  onToggle: () => void
  onIntervalChange: (ms: number) => void
  onRefreshNow: () => void
}

function formatIntervalLabel(ms: number): string {
  if (ms >= 60000 && ms % 60000 === 0) return `${ms / 60000}m`
  if (ms >= 1000) return `${Math.ceil(ms / 1000)}s`
  return `${ms}ms`
}

function formatTime(date: Date | null): string {
  if (!date) return '—'
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function AutoRefreshControl({
  enabled,
  intervalMs,
  remainingMs,
  progressPercent,
  lastRefreshedAt,
  isPaused,
  isFetching = false,
  onToggle,
  onIntervalChange,
  onRefreshNow
}: AutoRefreshControlProps): React.JSX.Element {
  const [menuOpen, setMenuOpen] = useState(false)
  const [customSeconds, setCustomSeconds] = useState(String(Math.max(1, Math.round(intervalMs / 1000))))
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setCustomSeconds(String(Math.max(1, Math.round(intervalMs / 1000))))
  }, [intervalMs])

  useEffect(() => {
    if (!menuOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [menuOpen])

  const applyCustomInterval = () => {
    const parsed = Number(customSeconds)
    if (!Number.isFinite(parsed) || parsed < 1) {
      setCustomSeconds('1')
      onIntervalChange(1000)
    } else {
      onIntervalChange(Math.round(parsed * 1000))
    }
    setMenuOpen(false)
  }

  const countdownSec = Math.max(1, Math.ceil(remainingMs / 1000))
  const tooltip = lastRefreshedAt
    ? `Última actualización: ${formatTime(lastRefreshedAt)}`
    : 'Aún no se ha actualizado'

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5">
      {isPaused && (
        <span
          className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10.5px] font-medium text-amber-300"
          title="Auto-refresh pausado mientras editas o tienes cambios sin guardar"
        >
          <Pause className="h-2.5 w-2.5 fill-amber-300/60" />
          Pausado (edición)
        </span>
      )}

      <div
        className="flex items-stretch overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900/90"
        title={tooltip}
      >
        <button
          type="button"
          onClick={onRefreshNow}
          disabled={isFetching}
          title={`Refrescar ahora · ${tooltip}`}
          className="inline-flex items-center gap-1.5 border-r border-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-indigo-400' : ''}`} />
          <span className="hidden sm:inline">Refrescar</span>
        </button>

        <button
          type="button"
          onClick={onToggle}
          title={enabled ? 'Desactivar auto-refresh' : 'Activar auto-refresh'}
          className={`relative inline-flex items-center gap-1.5 overflow-hidden px-2.5 py-1 text-[11px] font-medium transition-colors ${
            enabled
              ? isPaused
                ? 'bg-amber-500/10 text-amber-300 hover:bg-amber-500/15'
                : 'bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              enabled
                ? isPaused
                  ? 'bg-amber-400'
                  : 'bg-emerald-400 animate-pulse'
                : 'bg-slate-600'
            }`}
          />
          <span className="font-mono text-[10.5px]">
            {enabled ? (isPaused ? 'Auto' : `${countdownSec}s`) : 'Off'}
          </span>

          {enabled && !isPaused && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-emerald-950/60">
              <span
                className="block h-full bg-emerald-400/90 transition-[width] duration-100 ease-linear"
                style={{ width: `${progressPercent}%` }}
              />
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          title="Configurar intervalo de auto-refresh"
          className="inline-flex items-center border-l border-slate-800 px-1.5 py-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
          aria-label="Intervalo de auto-refresh"
        >
          <ChevronDown className={`h-3 w-3 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {menuOpen && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-52 rounded-xl border border-slate-700/90 bg-slate-950/95 p-2 shadow-2xl shadow-black/60 backdrop-blur-md">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[10.5px] font-medium uppercase tracking-wider text-slate-500">
              Intervalo
            </span>
            <span className="font-mono text-[10px] text-slate-400">
              {formatTime(lastRefreshedAt)}
            </span>
          </div>

          <div className="mb-2 grid grid-cols-3 gap-1">
            {AUTO_REFRESH_PRESETS.map((preset) => {
              const active = intervalMs === preset
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    onIntervalChange(preset)
                    setMenuOpen(false)
                  }}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                    active
                      ? 'border-indigo-500/70 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {formatIntervalLabel(preset)}
                </button>
              )
            })}
          </div>

          <div className="border-t border-slate-800 pt-2">
            <label className="mb-1 block px-0.5 text-[10.5px] text-slate-400">
              Personalizado (segundos)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                step={1}
                value={customSeconds}
                onChange={(e) => setCustomSeconds(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    applyCustomInterval()
                  }
                }}
                className="h-7 w-full rounded-md border border-slate-700 bg-slate-900 px-2 font-mono text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={applyCustomInterval}
                className="h-7 shrink-0 rounded-md bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-500"
              >
                Aplicar
              </button>
            </div>
          </div>

          <div className="mt-2 border-t border-slate-800 pt-1.5 text-[10px] text-slate-500 px-0.5">
            Última: <span className="font-mono text-slate-400">{formatTime(lastRefreshedAt)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
