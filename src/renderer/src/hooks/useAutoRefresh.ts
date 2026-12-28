import { useCallback, useEffect, useRef, useState } from 'react'

export const AUTO_REFRESH_PRESETS = [1000, 2000, 5000, 10000, 30000, 60000] as const

export interface UseAutoRefreshOptions {
  onRefresh: () => void | Promise<void>
  defaultEnabled?: boolean
  defaultIntervalMs?: number
  paused?: boolean
  isFetching?: boolean
}

export interface UseAutoRefreshReturn {
  enabled: boolean
  intervalMs: number
  remainingMs: number
  progressPercent: number
  lastRefreshedAt: Date | null
  isPaused: boolean
  toggle: () => void
  setEnabled: (enabled: boolean) => void
  setIntervalMs: (ms: number) => void
  triggerNow: () => void
}

const MIN_INTERVAL_MS = 1000
const TICK_MS = 100

export function shouldFireAutoRefresh(state: {
  enabled: boolean
  paused: boolean
  isFetching: boolean
}): boolean {
  return state.enabled && !state.paused && !state.isFetching
}

function clampInterval(ms: number): number {
  if (!Number.isFinite(ms)) return 5000
  return Math.max(MIN_INTERVAL_MS, Math.round(ms))
}

export function useAutoRefresh({
  onRefresh,
  defaultEnabled = false,
  defaultIntervalMs = 5000,
  paused = false,
  isFetching = false
}: UseAutoRefreshOptions): UseAutoRefreshReturn {
  const initialInterval = clampInterval(defaultIntervalMs)
  const [enabled, setEnabledState] = useState<boolean>(defaultEnabled)
  const [intervalMs, setIntervalMsState] = useState<number>(initialInterval)
  const [remainingMs, setRemainingMs] = useState<number>(initialInterval)
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null)

  const onRefreshRef = useRef(onRefresh)
  const enabledRef = useRef(enabled)
  const pausedRef = useRef(paused)
  const isFetchingRef = useRef(isFetching)
  const intervalMsRef = useRef(intervalMs)
  const remainingMsRef = useRef(remainingMs)
  const inFlightRef = useRef(false)
  const lastTickRef = useRef<number>(Date.now())

  onRefreshRef.current = onRefresh
  enabledRef.current = enabled
  pausedRef.current = paused
  isFetchingRef.current = isFetching
  intervalMsRef.current = intervalMs

  const executeRefresh = useCallback(() => {
    if (inFlightRef.current || isFetchingRef.current) return
    inFlightRef.current = true
    remainingMsRef.current = intervalMsRef.current
    setRemainingMs(intervalMsRef.current)

    Promise.resolve()
      .then(() => onRefreshRef.current())
      .catch(() => {
        // Errors are handled by caller state
      })
      .finally(() => {
        inFlightRef.current = false
        setLastRefreshedAt(new Date())
        lastTickRef.current = Date.now()
      })
  }, [])

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next)
    enabledRef.current = next
    const resetVal = intervalMsRef.current
    remainingMsRef.current = resetVal
    setRemainingMs(resetVal)
    lastTickRef.current = Date.now()
  }, [])

  const toggle = useCallback(() => {
    setEnabled(!enabledRef.current)
  }, [setEnabled])

  const setIntervalMs = useCallback((ms: number) => {
    const clamped = clampInterval(ms)
    setIntervalMsState(clamped)
    intervalMsRef.current = clamped
    remainingMsRef.current = clamped
    setRemainingMs(clamped)
    lastTickRef.current = Date.now()
  }, [])

  const triggerNow = useCallback(() => {
    remainingMsRef.current = intervalMsRef.current
    setRemainingMs(intervalMsRef.current)
    lastTickRef.current = Date.now()
    executeRefresh()
  }, [executeRefresh])

  useEffect(() => {
    if (!enabled) {
      remainingMsRef.current = intervalMsRef.current
      setRemainingMs(intervalMsRef.current)
      return
    }

    lastTickRef.current = Date.now()
    const timer = window.setInterval(() => {
      const now = Date.now()
      const elapsed = now - lastTickRef.current
      lastTickRef.current = now

      if (
        !shouldFireAutoRefresh({
          enabled: enabledRef.current,
          paused: pausedRef.current,
          isFetching: isFetchingRef.current || inFlightRef.current
        })
      ) {
        return
      }

      const nextRemaining = remainingMsRef.current - elapsed
      if (nextRemaining <= 0) {
        remainingMsRef.current = intervalMsRef.current
        setRemainingMs(intervalMsRef.current)
        executeRefresh()
      } else {
        remainingMsRef.current = nextRemaining
        setRemainingMs(nextRemaining)
      }
    }, TICK_MS)

    return () => window.clearInterval(timer)
  }, [enabled, executeRefresh])

  const isPaused = enabled && Boolean(paused)
  const progressPercent =
    enabled && intervalMs > 0
      ? Math.min(100, Math.max(0, ((intervalMs - remainingMs) / intervalMs) * 100))
      : 0

  return {
    enabled,
    intervalMs,
    remainingMs,
    progressPercent,
    lastRefreshedAt,
    isPaused,
    toggle,
    setEnabled,
    setIntervalMs,
    triggerNow
  }
}
