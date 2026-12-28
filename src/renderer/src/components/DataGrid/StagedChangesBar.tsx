import { useEffect, useState } from 'react'
import { Check, Code2, Copy, Loader2, RotateCcw, Save, X } from 'lucide-react'
import type { DbDialect } from '@shared/types'

export interface StagedChangesBarProps {
  updatedCount: number
  insertedCount: number
  deletedCount: number
  committing?: boolean
  dialect?: DbDialect
  onPreviewSql: () => Promise<string[]>
  onDiscard: () => void
  onCommit: () => void
}

export function StagedChangesBar({
  updatedCount,
  insertedCount,
  deletedCount,
  committing = false,
  dialect,
  onPreviewSql,
  onDiscard,
  onCommit
}: StagedChangesBarProps): React.JSX.Element | null {
  const total = updatedCount + insertedCount + deletedCount
  const [modalOpen, setModalOpen] = useState(false)
  const [loadingSql, setLoadingSql] = useState(false)
  const [sqlLines, setSqlLines] = useState<string[]>([])
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!modalOpen) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setModalOpen(false)
      }
    }
    document.addEventListener('keydown', handleKey, true)
    return () => document.removeEventListener('keydown', handleKey, true)
  }, [modalOpen])

  if (total === 0) return null

  const handleOpenPreview = async () => {
    setModalOpen(true)
    setLoadingSql(true)
    setPreviewError(null)
    try {
      const statements = await onPreviewSql()
      setSqlLines(statements)
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'No se pudo generar la vista previa SQL')
    } finally {
      setLoadingSql(false)
    }
  }

  const handleCopySql = async () => {
    const joined = sqlLines.join('\n')
    if (!joined) return
    try {
      await navigator.clipboard.writeText(joined)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      // Clipboard may be unavailable
    }
  }

  return (
    <>
      <div className="sticky bottom-0 z-30 flex flex-wrap items-center justify-between gap-2 border-t border-indigo-500/30 bg-slate-950/95 px-3 py-2 shadow-[0_-8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11.5px] font-medium text-slate-300">
            Cambios pendientes
          </span>
          {updatedCount > 0 && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              {updatedCount} {updatedCount === 1 ? 'editada' : 'editadas'}
            </span>
          )}
          {insertedCount > 0 && (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
              {insertedCount} {insertedCount === 1 ? 'nueva' : 'nuevas'}
            </span>
          )}
          {deletedCount > 0 && (
            <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
              {deletedCount} {deletedCount === 1 ? 'eliminada' : 'eliminadas'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleOpenPreview}
            disabled={committing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <Code2 className="h-3.5 w-3.5 text-indigo-400" />
            <span>Ver SQL</span>
          </button>

          <button
            type="button"
            onClick={onDiscard}
            disabled={committing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-300 transition-colors hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Descartar</span>
            <kbd className="rounded border border-slate-700 bg-slate-800/80 px-1 font-mono text-[9.5px] text-slate-400">
              Esc
            </kbd>
          </button>

          <button
            type="button"
            onClick={onCommit}
            disabled={committing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11.5px] font-semibold text-white shadow-lg shadow-indigo-950/50 transition-colors hover:bg-indigo-500 disabled:opacity-60"
          >
            {committing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Guardar cambios</span>
            <kbd className="rounded border border-indigo-400/40 bg-indigo-700/60 px-1 font-mono text-[9.5px] text-indigo-100">
              Ctrl+S
            </kbd>
          </button>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-slate-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-slate-100">Vista previa SQL</h3>
                {dialect && (
                  <span className="rounded-md border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-400">
                    {dialect}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopySql}
                  disabled={loadingSql || sqlLines.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11.5px] text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copied ? 'Copiado' : 'Copiar SQL'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  aria-label="Cerrar modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-auto p-4">
              {loadingSql ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  <span>Generando sentencias SQL...</span>
                </div>
              ) : previewError ? (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {previewError}
                </div>
              ) : sqlLines.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Sin sentencias SQL pendientes.
                </div>
              ) : (
                <div className="space-y-2">
                  {sqlLines.map((stmt, idx) => (
                    <pre
                      key={`${idx}-${stmt.slice(0, 16)}`}
                      className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/90 p-3 font-mono text-[12px] leading-relaxed text-indigo-100"
                    >
                      {stmt}
                    </pre>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/50 px-4 py-2.5 text-[11px] text-slate-400">
              <span>{sqlLines.length} sentencias en transacción</span>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 font-medium text-slate-200 hover:bg-slate-700"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
