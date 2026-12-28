import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Pipette, X } from 'lucide-react'
import {
  QUICK_COLOR_PRESETS,
  detectCellColor,
  formatPickedColor,
  getContrastRatio,
  type DetectedColor
} from '../../utils/colorUtils'

export interface ColorCellProps {
  value: unknown
  columnName: string
  detected: DetectedColor | null
  nullable?: boolean
  editable?: boolean
  isColorColumn?: boolean
  onChange?: (nextValue: string | null) => void
}

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(148,163,184,0.28) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.28) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.28) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.28) 75%)',
  backgroundSize: '8px 8px',
  backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px',
  backgroundColor: 'rgba(15, 23, 42, 0.9)'
}

export function ColorCell({
  value,
  columnName,
  detected,
  nullable = true,
  editable = false,
  isColorColumn = false,
  onChange
}: ColorCellProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string>('')
  const [copied, setCopied] = useState(false)
  const [position, setPosition] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const draftDetected = useMemo(() => {
    const parsed = detectCellColor(draft, columnName)
    return parsed ?? detectCellColor(draft, 'color')
  }, [draft, columnName])

  const openPopover = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!editable) return

    const initial =
      typeof value === 'string' && value.trim().length > 0
        ? value.trim()
        : (detected?.raw ?? '#6366F1')
    setDraft(initial)

    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect()
      const popWidth = 264
      const popHeight = 310
      const margin = 8
      let left = rect.left
      let top = rect.bottom + 6
      if (left + popWidth > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - popWidth - margin)
      }
      if (top + popHeight > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - popHeight - 6)
      }
      setPosition({ top, left })
    }
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return

    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open])

  const handleCopy = async () => {
    const text = draft || detected?.raw || (typeof value === 'string' ? value : '')
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  }

  const handleApply = () => {
    const trimmed = draft.trim()
    onChange?.(trimmed === '' ? (nullable ? null : '') : trimmed)
    setOpen(false)
  }

  const handleSetNull = () => {
    onChange?.(null)
    setOpen(false)
  }

  const previewColor = draftDetected ?? detected
  const contrastWhite = previewColor
    ? getContrastRatio(previewColor.rgb, [255, 255, 255]).toFixed(1)
    : null
  const contrastDark = previewColor
    ? getContrastRatio(previewColor.rgb, [15, 23, 42]).toFixed(1)
    : null

  const isNullOrEmpty = value === null || value === undefined || value === ''
  const displayRaw =
    detected?.raw ?? (typeof value === 'string' ? value : value === null ? '' : String(value))

  return (
    <div
      className="relative flex items-center gap-1.5 min-w-0 max-w-full"
      onDoubleClick={(e) => {
        if (editable) {
          e.stopPropagation()
          openPopover(e)
        }
      }}
    >
      {detected ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={openPopover}
          title={
            editable
              ? `Editar color (${detected.format})`
              : `${detected.raw} (${detected.format})`
          }
          className={`group flex items-center gap-1.5 min-w-0 max-w-full rounded px-1 py-0.5 -mx-1 transition-colors ${
            editable ? 'hover:bg-slate-800/80 cursor-pointer' : 'cursor-default'
          }`}
        >
          <span
            className="bg-checkerboard relative inline-flex h-4 w-4 shrink-0 overflow-hidden rounded-[4px] border border-white/20 shadow-inner"
            style={CHECKERBOARD_STYLE}
          >
            <span
              className="absolute inset-0"
              style={{ backgroundColor: detected.cssColor }}
            />
          </span>
          <span className="truncate font-mono text-[11.5px] text-slate-200 group-hover:text-white">
            {displayRaw}
          </span>
          {detected.alpha < 1 && (
            <span className="shrink-0 rounded bg-slate-800/90 border border-slate-700/80 px-1 py-px font-mono text-[9.5px] text-slate-400">
              {Math.round(detected.alpha * 100)}%
            </span>
          )}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={openPopover}
          title={editable && isColorColumn ? 'Elegir color' : undefined}
          className={`group flex items-center gap-1.5 min-w-0 rounded px-1 py-0.5 -mx-1 transition-colors ${
            editable && isColorColumn ? 'hover:bg-slate-800/80 cursor-pointer' : 'cursor-default'
          }`}
        >
          {isColorColumn && (
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-dashed border-slate-600 bg-slate-900/60 text-slate-500 group-hover:border-indigo-400/70 group-hover:text-indigo-300">
              <Pipette className="h-2.5 w-2.5" />
            </span>
          )}
          {isNullOrEmpty ? (
            <span className="rounded bg-slate-800/70 px-1.5 py-px font-mono text-[10px] tracking-wide text-slate-500">
              {value === '' ? '""' : 'NULL'}
            </span>
          ) : (
            <span className="truncate font-mono text-[11.5px] text-slate-300">{displayRaw}</span>
          )}
        </button>
      )}

      {open && (
        <div
          ref={popoverRef}
          style={{ top: position.top, left: position.left }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-[264px] rounded-xl border border-slate-700/90 bg-slate-950/95 p-3 shadow-2xl shadow-black/60 backdrop-blur-md"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Pipette className="h-3.5 w-3.5 text-indigo-400" />
              <span className="text-[11px] font-medium text-slate-200 truncate max-w-[160px]">
                {columnName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
              aria-label="Cerrar selector"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-2.5 flex items-center gap-2">
            <label
              className="bg-checkerboard relative h-9 w-11 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-white/20 shadow-inner"
              style={CHECKERBOARD_STYLE}
              title="Selector nativo de color"
            >
              <span
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: previewColor?.cssColor ?? '#6366f1' }}
              />
              <input
                type="color"
                value={previewColor?.hexForPicker ?? '#6366f1'}
                onChange={(e) => {
                  const formatted = formatPickedColor(e.target.value, detected)
                  setDraft(formatted)
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleApply()
                }
              }}
              placeholder="#6366F1 / rgb() / hsl()"
              className="h-9 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 font-mono text-[12px] text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40"
              autoFocus
            />
          </div>

          <div className="mb-2.5 grid grid-cols-6 gap-1.5">
            {QUICK_COLOR_PRESETS.map((preset) => {
              const active = previewColor?.hexForPicker.toLowerCase() === preset.toLowerCase()
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraft(formatPickedColor(preset, detected))}
                  title={preset}
                  className={`h-6 w-full rounded-md border transition-transform hover:scale-105 ${
                    active ? 'border-white ring-2 ring-indigo-500/60' : 'border-white/15'
                  }`}
                  style={{ backgroundColor: preset }}
                />
              )
            })}
          </div>

          {previewColor && (
            <div className="mb-2.5 flex items-center gap-1.5">
              <div
                className="flex flex-1 items-center justify-between rounded-md border border-white/10 px-2 py-1 text-[10.5px] font-medium"
                style={{ backgroundColor: previewColor.hexForPicker, color: '#ffffff' }}
              >
                <span>Aa</span>
                <span className="font-mono text-[9.5px] opacity-90">{contrastWhite}:1</span>
              </div>
              <div
                className="flex flex-1 items-center justify-between rounded-md border border-white/10 px-2 py-1 text-[10.5px] font-medium"
                style={{ backgroundColor: previewColor.hexForPicker, color: '#0f172a' }}
              >
                <span>Aa</span>
                <span className="font-mono text-[9.5px] opacity-90">{contrastDark}:1</span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-1.5 border-t border-slate-800 pt-2.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
              {nullable && (
                <button
                  type="button"
                  onClick={handleSetNull}
                  className="rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 font-mono text-[10.5px] text-slate-400 hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-300"
                >
                  NULL
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleApply}
              className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white shadow hover:bg-indigo-500"
            >
              Aplicar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
