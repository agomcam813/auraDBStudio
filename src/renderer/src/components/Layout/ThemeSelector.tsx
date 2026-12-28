import React, { useEffect, useRef, useState } from 'react'
import { Check, Palette } from 'lucide-react'
import { THEMES, type ThemeId } from '../../hooks/useTheme'

export interface ThemeSelectorProps {
  theme: ThemeId
  onChange: (theme: ThemeId) => void
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = ({ theme, onChange }) => {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0]

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`Tema actual: ${current.name}`}
        className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
      >
        <span
          className="h-2.5 w-2.5 rounded-full border border-white/25"
          style={{ backgroundColor: current.accentSwatch }}
        />
        <Palette className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div className="glass-panel absolute top-full right-0 z-50 mt-1.5 w-48 rounded-xl p-1.5 animate-slide-up">
          <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
            Tema visual
          </div>
          {THEMES.map((t) => {
            const active = t.id === theme
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onChange(t.id)
                  setOpen(false)
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                  active
                    ? 'bg-indigo-500/20 text-indigo-200'
                    : 'text-zinc-300 hover:bg-white/[0.06]'
                }`}
              >
                <span className="flex shrink-0 items-center -space-x-1">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/20"
                    style={{ backgroundColor: t.bgSwatch }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-white/20"
                    style={{ backgroundColor: t.accentSwatch }}
                  />
                </span>
                <span className="flex-1 truncate">{t.name}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
