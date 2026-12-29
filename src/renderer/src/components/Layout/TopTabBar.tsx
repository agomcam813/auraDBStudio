import React from 'react'
import { Code2, GitFork, HardDrive, Layers, Plus, Table2, X } from 'lucide-react'
import { ThemeSelector } from './ThemeSelector'
import type { ThemeId } from '../../hooks/useTheme'

export interface WorkspaceTab {
  id: string
  type: 'table' | 'query' | 'structure' | 'schema' | 'admin'
  title: string
  connectionId: string
  schema?: string
  table?: string
  schemaSubTab?: 'er' | 'views' | 'constraints'
  adminSection?: 'storage' | 'roles' | 'events'
  dirty?: boolean
}

export interface TopTabBarProps {
  tabs: WorkspaceTab[]
  activeTabId: string | null
  theme?: ThemeId
  onThemeChange?: (theme: ThemeId) => void
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onNewQueryTab: () => void
}

function getTabIcon(type: WorkspaceTab['type'], active: boolean): React.ReactNode {
  const cls = active ? 'text-indigo-400' : 'text-zinc-500 group-hover:text-zinc-300'
  switch (type) {
    case 'table':
      return <Table2 className={`h-3.5 w-3.5 shrink-0 transition-colors ${cls}`} />
    case 'structure':
      return <Layers className={`h-3.5 w-3.5 shrink-0 transition-colors ${active ? 'text-cyan-400' : 'text-zinc-500 group-hover:text-zinc-300'}`} />
    case 'query':
      return <Code2 className={`h-3.5 w-3.5 shrink-0 transition-colors ${active ? 'text-violet-400' : 'text-zinc-500 group-hover:text-zinc-300'}`} />
    case 'schema':
      return <GitFork className={`h-3.5 w-3.5 shrink-0 transition-colors ${active ? 'text-indigo-400' : 'text-zinc-500 group-hover:text-zinc-300'}`} />
    case 'admin':
      return <HardDrive className={`h-3.5 w-3.5 shrink-0 transition-colors ${active ? 'text-emerald-400' : 'text-zinc-500 group-hover:text-zinc-300'}`} />
  }
}

export const TopTabBar: React.FC<TopTabBarProps> = ({
  tabs,
  activeTabId,
  theme = 'obsidian',
  onThemeChange,
  onSelectTab,
  onCloseTab,
  onNewQueryTab
}) => {
  const handleMouseDown = (e: React.MouseEvent, id: string): void => {
    if (e.button === 1) {
      e.preventDefault()
      onCloseTab(id)
    }
  }

  return (
    <div className="glass-bar flex h-10 shrink-0 items-center border-b border-white/[0.07] bg-obsidian-900 select-none">
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId
          const tooltip = tab.schema && tab.table ? `${tab.schema}.${tab.table}` : tab.title

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              title={tooltip}
              onClick={() => onSelectTab(tab.id)}
              onMouseDown={(e) => handleMouseDown(e, tab.id)}
              className={`group relative flex h-8 max-w-[210px] min-w-[116px] shrink-0 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-xs font-medium transition-all ${
                active
                  ? 'border-white/[0.1] bg-obsidian-800 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                  : 'border-transparent bg-transparent text-zinc-400 hover:bg-white/[0.035] hover:text-zinc-200'
              }`}
            >
              {active && (
                <span className="pointer-events-none absolute inset-x-2 -top-px h-[2px] rounded-full bg-gradient-to-r from-indigo-500/80 via-violet-400 to-indigo-500/80" />
              )}

              {getTabIcon(tab.type, active)}

              <span className="truncate">{tab.title}</span>

              <div className="ml-auto flex items-center pl-1">
                {tab.dirty ? (
                  <span className="relative flex h-4 w-4 items-center justify-center">
                    <span
                      title="Cambios sin guardar"
                      className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)] transition-opacity group-hover:opacity-0"
                    />
                    <button
                      type="button"
                      aria-label={`Cerrar ${tab.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onCloseTab(tab.id)
                      }}
                      className="absolute inset-0 flex items-center justify-center rounded text-zinc-400 opacity-0 transition-all hover:bg-white/10 hover:text-zinc-100 group-hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Cerrar ${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onCloseTab(tab.id)
                    }}
                    className={`flex h-4 w-4 items-center justify-center rounded text-zinc-500 transition-all hover:bg-white/10 hover:text-zinc-100 ${
                      active ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )
        })}

        {tabs.length === 0 && (
          <span className="px-2 text-xs text-zinc-600">Sin pestañas abiertas</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 border-l border-white/[0.06] px-1.5">
        {onThemeChange && <ThemeSelector theme={theme} onChange={onThemeChange} />}
        <button
          type="button"
          onClick={onNewQueryTab}
          title="Nueva consulta SQL (Ctrl+N)"
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">SQL</span>
        </button>
      </div>
    </div>
  )
}
