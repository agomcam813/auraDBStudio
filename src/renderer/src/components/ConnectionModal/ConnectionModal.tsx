import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FilePlus2,
  FolderOpen,
  HardDrive,
  Loader2,
  Plug,
  ShieldCheck,
  X
} from 'lucide-react'
import type { ConnectionConfig, ConnectionTestResult, DbDialect } from '@shared/types'

export interface ConnectionModalProps {
  isOpen: boolean
  initial?: ConnectionConfig | null
  onClose: () => void
  onTest: (conn: Partial<ConnectionConfig>) => Promise<ConnectionTestResult>
  onSave: (conn: Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string }) => Promise<void>
  onPickSqliteFile: (mode: 'open' | 'create') => Promise<string | null>
}

const COLOR_SWATCHES = [
  '#6366f1', // Indigo
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#f43f5e', // Rose
  '#ec4899', // Pink
  '#64748b'  // Slate
]

const DIALECT_OPTIONS: {
  id: DbDialect
  title: string
  subtitle: string
  code: string
  defaultPort?: number
  activeClass: string
  badgeClass: string
}[] = [
  {
    id: 'postgres',
    title: 'PostgreSQL',
    subtitle: 'Puerto 5432',
    code: 'PG',
    defaultPort: 5432,
    activeClass: 'border-indigo-400/50 bg-indigo-500/12 text-zinc-100',
    badgeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30'
  },
  {
    id: 'mysql',
    title: 'MySQL / MariaDB',
    subtitle: 'Puerto 3306',
    code: 'MY',
    defaultPort: 3306,
    activeClass: 'border-amber-400/50 bg-amber-500/12 text-zinc-100',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/30'
  },
  {
    id: 'sqlite',
    title: 'SQLite',
    subtitle: 'Archivo local',
    code: 'SQ',
    activeClass: 'border-emerald-400/50 bg-emerald-500/12 text-zinc-100',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
  },
  {
    id: 'mongodb',
    title: 'MongoDB / NoSQL',
    subtitle: 'Atlas / URI / JSON',
    code: 'MG',
    defaultPort: 27017,
    activeClass: 'border-lime-400/50 bg-lime-500/12 text-zinc-100',
    badgeClass: 'bg-lime-500/20 text-lime-300 border-lime-400/30'
  }
]

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  isOpen,
  initial = null,
  onClose,
  onTest,
  onSave,
  onPickSqliteFile
}) => {
  const [dialect, setDialect] = useState<DbDialect>('postgres')
  const [name, setName] = useState('')
  const [colorTag, setColorTag] = useState('#6366f1')
  const [host, setHost] = useState('localhost')
  const [port, setPort] = useState('5432')
  const [user, setUser] = useState('postgres')
  const [password, setPassword] = useState('')
  const [database, setDatabase] = useState('postgres')
  const [ssl, setSsl] = useState(false)
  const [filePath, setFilePath] = useState('')
  const [connectionUri, setConnectionUri] = useState('')

  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return
    setTestResult(null)
    setFormError(null)
    if (initial) {
      setDialect(initial.dialect)
      setName(initial.name)
      setColorTag(initial.colorTag || '#6366f1')
      setHost(initial.host || 'localhost')
      setPort(String(initial.port ?? (initial.dialect === 'mysql' ? 3306 : 5432)))
      setUser(initial.user || '')
      setPassword(initial.password || '')
      setDatabase(initial.database || '')
      setSsl(Boolean(initial.ssl))
      setFilePath(initial.filePath || '')
      setConnectionUri(initial.connectionUri || '')
    } else {
      setDialect('postgres')
      setName('')
      setColorTag('#6366f1')
      setHost('localhost')
      setPort('5432')
      setUser('postgres')
      setPassword('')
      setDatabase('postgres')
      setSsl(false)
      setFilePath('')
      setConnectionUri('')
    }
  }, [isOpen, initial])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleSelectDialect = (next: DbDialect): void => {
    setDialect(next)
    setTestResult(null)
    setFormError(null)
    if (next === 'postgres') {
      if (port === '3306' || !port) setPort('5432')
      if (user === 'root' || !user) setUser('postgres')
      if (!database) setDatabase('postgres')
    } else if (next === 'mysql') {
      if (port === '5432' || port === '27017' || !port) setPort('3306')
      if (user === 'postgres' || !user) setUser('root')
    } else if (next === 'mongodb') {
      if (port === '5432' || port === '3306' || !port) setPort('27017')
      if (!connectionUri && !filePath) setConnectionUri('mongodb://localhost:27017')
      if (!database || database === 'postgres') setDatabase('test')
    }
  }

  const buildPayload = (): Omit<ConnectionConfig, 'id' | 'createdAt'> & { id?: string } => {
    const parsedPort = Number(port) || (dialect === 'mysql' ? 3306 : 5432)
    const fallbackName =
      name.trim() ||
      (dialect === 'sqlite'
        ? filePath.split(/[/\\]/).pop() || 'SQLite Local'
        : dialect === 'mongodb'
          ? filePath
            ? filePath.split(/[/\\]/).pop() || 'NoSQL JSON'
            : `MongoDB (${database || 'cluster'})`
          : `${dialect === 'mysql' ? 'MySQL' : 'PostgreSQL'} (${database || host})`)

    if (dialect === 'sqlite') {
      return {
        ...(initial?.id ? { id: initial.id } : {}),
        name: fallbackName,
        dialect: 'sqlite',
        colorTag,
        database: database.trim() || filePath.split(/[/\\]/).pop() || 'main.sqlite',
        filePath: filePath.trim(),
        isDemo: initial?.isDemo
      }
    }

    if (dialect === 'mongodb') {
      return {
        ...(initial?.id ? { id: initial.id } : {}),
        name: fallbackName,
        dialect: 'mongodb',
        colorTag,
        database: database.trim() || 'nosql',
        connectionUri: filePath.trim() && !connectionUri.trim() ? undefined : connectionUri.trim(),
        filePath: !connectionUri.trim() && filePath.trim() ? filePath.trim() : undefined,
        isDemo: initial?.isDemo
      }
    }

    return {
      ...(initial?.id ? { id: initial.id } : {}),
      name: fallbackName,
      dialect,
      colorTag,
      host: host.trim() || 'localhost',
      port: parsedPort,
      user: user.trim(),
      password,
      database: database.trim(),
      ssl,
      isDemo: initial?.isDemo
    }
  }

  const validate = (): string | null => {
    if (dialect === 'sqlite') {
      if (!filePath.trim()) return 'Selecciona o crea un archivo SQLite.'
      return null
    }
    if (dialect === 'mongodb') {
      if (!connectionUri.trim() && !filePath.trim()) {
        return 'Introduce una URI de MongoDB (mongodb://...) o selecciona un archivo JSON NoSQL.'
      }
      return null
    }
    if (!host.trim()) return 'El host es obligatorio.'
    if (!database.trim()) return 'El nombre de la base de datos es obligatorio.'
    return null
  }

  const handlePickFile = async (mode: 'open' | 'create'): Promise<void> => {
    const picked = await onPickSqliteFile(mode)
    if (picked) {
      setFilePath(picked)
      const fileName = picked.split(/[/\\]/).pop() || ''
      if (!database.trim() || database === 'postgres') setDatabase(fileName)
      if (!name.trim()) setName(fileName.replace(/\.(sqlite3?|db)$/i, '') || 'SQLite')
      setTestResult(null)
      setFormError(null)
    }
  }

  const handleTest = async (): Promise<void> => {
    const err = validate()
    if (err) {
      setFormError(err)
      return
    }
    setFormError(null)
    setTestResult(null)
    setTesting(true)
    try {
      const res = await onTest(buildPayload())
      setTestResult(res)
    } catch (e) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        error: e instanceof Error ? e.message : String(e)
      })
    } finally {
      setTesting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const err = validate()
    if (err) {
      setFormError(err)
      return
    }
    setFormError(null)
    setSaving(true)
    try {
      await onSave(buildPayload())
      onClose()
    } catch (errSave) {
      setFormError(errSave instanceof Error ? errSave.message : String(errSave))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="glass-panel flex max-h-[90vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl animate-slide-up"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.05]"
              style={{ boxShadow: `inset 0 0 18px ${colorTag}33` }}
            >
              <Database className="h-4.5 w-4.5" style={{ color: colorTag }} />
            </div>
            <div>
              <h2
                id="connection-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {initial ? 'Editar conexión' : 'Nueva conexión'}
              </h2>
              <p className="text-[11.5px] text-zinc-500">
                Configura PostgreSQL, MySQL / MariaDB o SQLite
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.07] hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Engine selector */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Motor de base de datos
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {DIALECT_OPTIONS.map((opt) => {
                  const selected = dialect === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectDialect(opt.id)}
                      className={`flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition-all ${
                        selected
                          ? opt.activeClass
                          : 'border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:border-white/[0.14] hover:bg-white/[0.045] hover:text-zinc-200'
                      }`}
                    >
                      <span
                        className={`rounded border px-1.5 py-px font-mono text-[10px] font-bold ${
                          selected
                            ? opt.badgeClass
                            : 'border-white/[0.08] bg-white/[0.04] text-zinc-400'
                        }`}
                      >
                        {opt.code}
                      </span>
                      <div className="leading-tight">
                        <div className="text-xs font-medium">{opt.title}</div>
                        <div className="text-[10.5px] text-zinc-500">{opt.subtitle}</div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Name & Color tag */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">
                  Nombre de la conexión
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej: Producción Analytics"
                  className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950/90 px-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none transition-colors focus:border-indigo-400/55"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">
                  Etiqueta de color
                </label>
                <div className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-obsidian-950/90 px-2.5">
                  {COLOR_SWATCHES.map((hex) => {
                    const active = colorTag.toLowerCase() === hex.toLowerCase()
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setColorTag(hex)}
                        title={hex}
                        className={`h-4.5 w-4.5 rounded-full transition-transform hover:scale-110 ${
                          active
                            ? 'scale-110 ring-2 ring-white/80 ring-offset-2 ring-offset-obsidian-950'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Connection fields */}
            {dialect === 'mongodb' ? (
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                <div className="flex items-center gap-2 text-xs font-medium text-lime-300">
                  <HardDrive className="h-3.5 w-3.5" />
                  MongoDB / Atlas o Archivo NoSQL JSON
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-zinc-400">
                    URI de conexión (deja vacío si usas archivo JSON local)
                  </label>
                  <input
                    type="text"
                    value={connectionUri}
                    onChange={(e) => setConnectionUri(e.target.value)}
                    placeholder="mongodb://localhost:27017 o mongodb+srv://..."
                    className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-lime-400/50"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-zinc-400">
                    Nombre de la base de datos
                  </label>
                  <input
                    type="text"
                    value={database}
                    onChange={(e) => setDatabase(e.target.value)}
                    placeholder="mi_base_nosql"
                    className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-lime-400/50"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await onPickSqliteFile('open')
                      if (picked) {
                        setFilePath(picked)
                        setConnectionUri('')
                        const fn = picked.split(/[/\\]/).pop() || 'nosql.json'
                        setDatabase(fn)
                        if (!name.trim()) setName(fn.replace(/\.json$/i, ''))
                      }
                    }}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-lime-400" />
                    Abrir archivo JSON NoSQL
                  </button>
                  {filePath && (
                    <span className="truncate font-mono text-[11px] text-zinc-400">{filePath}</span>
                  )}
                </div>
              </div>
            ) : dialect === 'sqlite' ? (
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
                  <HardDrive className="h-3.5 w-3.5" />
                  Archivo local SQLite
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-zinc-400">
                    Ruta del archivo
                  </label>
                  <input
                    type="text"
                    value={filePath}
                    onChange={(e) => setFilePath(e.target.value)}
                    placeholder="C:\ruta\mi_base.sqlite"
                    className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 outline-none transition-colors focus:border-emerald-400/50"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handlePickFile('open')}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                    Abrir archivo
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePickFile('create')}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08]"
                  >
                    <FilePlus2 className="h-3.5 w-3.5 text-cyan-400" />
                    Crear nuevo
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                <div className="grid grid-cols-[1fr_110px] gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">Host</label>
                    <input
                      type="text"
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      placeholder="localhost"
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-400/55"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">Puerto</label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={port}
                      onChange={(e) => setPort(e.target.value)}
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 font-mono text-xs text-zinc-100 tabular-nums outline-none focus:border-indigo-400/55"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">Usuario</label>
                    <input
                      type="text"
                      value={user}
                      onChange={(e) => setUser(e.target.value)}
                      placeholder={dialect === 'mysql' ? 'root' : 'postgres'}
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-400/55"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">
                      Contraseña
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-400/55"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-[1fr_auto] items-end gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">
                      Base de datos
                    </label>
                    <input
                      type="text"
                      value={database}
                      onChange={(e) => setDatabase(e.target.value)}
                      placeholder={dialect === 'mysql' ? 'app_db' : 'postgres'}
                      className="h-9 w-full rounded-lg border border-white/[0.09] bg-obsidian-950 px-3 font-mono text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-400/55"
                    />
                  </div>

                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/[0.08] bg-obsidian-950 px-3 text-xs text-zinc-300 transition-colors hover:border-white/[0.15]">
                    <input
                      type="checkbox"
                      checked={ssl}
                      onChange={(e) => setSsl(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-500"
                    />
                    <ShieldCheck className="h-3.5 w-3.5 text-zinc-400" />
                    SSL
                  </label>
                </div>
              </div>
            )}

            {/* Feedback banners */}
            {formError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200 animate-fade-in">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            {testResult && (
              <div
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs animate-fade-in ${
                  testResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <span>
                      {testResult.ok ? 'Conexión exitosa' : 'No se pudo conectar'}
                    </span>
                    {testResult.ok && (
                      <span className="rounded-full border border-emerald-400/25 bg-emerald-500/15 px-2 py-px font-mono text-[10.5px] text-emerald-300 tabular-nums">
                        {testResult.latencyMs} ms
                      </span>
                    )}
                    {testResult.ok && testResult.serverVersion && (
                      <span className="truncate rounded-full border border-white/[0.1] bg-white/[0.06] px-2 py-px font-mono text-[10.5px] text-zinc-200">
                        {testResult.serverVersion}
                      </span>
                    )}
                  </div>
                  {!testResult.ok && testResult.error && (
                    <p className="mt-0.5 break-words text-rose-200/80">
                      {testResult.error}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] bg-obsidian-950/60 px-5 py-3">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || saving}
              className="flex h-8.5 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08] disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              ) : (
                <Plug className="h-3.5 w-3.5 text-zinc-400" />
              )}
              Probar conexión
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex h-8.5 items-center rounded-lg px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-200"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex h-8.5 items-center gap-1.5 rounded-lg bg-indigo-500 px-4 text-xs font-semibold text-white shadow-[0_0_20px_-6px_rgba(99,102,241,0.85)] transition-colors hover:bg-indigo-400 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Guardar y conectar
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
