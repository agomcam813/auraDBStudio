import React from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  X
} from 'lucide-react'
import type { AppUpdateStatus } from '@shared/types'

export interface UpdateModalProps {
  isOpen: boolean
  status: AppUpdateStatus | null
  onClose: () => void
  onCheck: () => void
  onDownload: () => void
  onInstall: () => void
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  status,
  onClose,
  onCheck,
  onDownload,
  onInstall
}) => {
  if (!isOpen) return null

  const state = status?.state ?? 'idle'
  const currentVersion = status?.currentVersion ?? '0.1.0'
  const pct = Math.min(100, Math.max(0, status?.progressPercent ?? 0))

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-panel w-full max-w-md rounded-2xl p-5 text-zinc-100 animate-slide-up"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Actualizaciones de AuraDB Studio</h3>
              <p className="font-mono text-[11px] text-zinc-400">
                Versión instalada: v{currentVersion}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 rounded-xl border border-white/[0.08] bg-obsidian-950/70 p-3.5 text-xs">
          {state === 'checking' && (
            <div className="flex items-center gap-2 text-indigo-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{status?.message ?? 'Buscando actualizaciones...'}</span>
            </div>
          )}

          {state === 'available' && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 font-medium text-emerald-300">
                <Download className="h-4 w-4" />
                <span>Nueva versión v{status?.availableVersion} disponible</span>
              </div>
              {status?.releaseNotes && (
                <pre className="max-h-32 overflow-auto rounded-lg border border-white/[0.06] bg-obsidian-900 p-2 font-sans text-[11px] whitespace-pre-wrap text-zinc-300">
                  {status.releaseNotes}
                </pre>
              )}
            </div>
          )}

          {state === 'downloading' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-indigo-200">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Descargando v{status?.availableVersion}...
                </span>
                <span className="font-mono tabular-nums">{pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {state === 'downloaded' && (
            <div className="flex items-center gap-2 font-medium text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{status?.message}</span>
            </div>
          )}

          {state === 'not-available' && (
            <div className="flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{status?.message}</span>
            </div>
          )}

          {state === 'dev-mode' && (
            <div className="flex items-start gap-2 text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span className="leading-relaxed">{status?.message}</span>
            </div>
          )}

          {state === 'error' && (
            <div className="flex items-start gap-2 text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span className="break-words">{status?.message ?? 'Error buscando actualizaciones.'}</span>
            </div>
          )}

          {state === 'idle' && (
            <div className="text-zinc-400">
              {status?.message ?? 'Comprueba si hay una nueva versión publicada en GitHub Releases.'}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 items-center rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-zinc-300 hover:bg-white/[0.08]"
          >
            Cerrar
          </button>

          {state === 'available' && (
            <button
              type="button"
              onClick={onDownload}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar v{status?.availableVersion}
            </button>
          )}

          {state === 'downloaded' && (
            <button
              type="button"
              onClick={onInstall}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Reiniciar y actualizar
            </button>
          )}

          {(state === 'idle' ||
            state === 'not-available' ||
            state === 'error' ||
            state === 'dev-mode') && (
            <button
              type="button"
              onClick={onCheck}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Buscar actualizaciones
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
