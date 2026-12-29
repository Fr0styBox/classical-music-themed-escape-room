export const PRELOAD_RELOAD_STORAGE_KEY =
  'classical-music-escape-room-preload-reload-at'
export const PRELOAD_RELOAD_COOLDOWN_MS = 10_000

export function registerPreloadErrorReload(
  targetWindow = globalThis.window,
  { now = () => Date.now(), cooldownMs = PRELOAD_RELOAD_COOLDOWN_MS } = {},
) {
  if (!targetWindow || typeof targetWindow.addEventListener !== 'function') {
    return () => {}
  }

  const handlePreloadError = (event) => {
    const currentTime = now()
    let lastReloadAt = Number.NaN

    try {
      const saved = targetWindow.sessionStorage?.getItem(
        PRELOAD_RELOAD_STORAGE_KEY,
      )
      if (saved !== null && saved !== undefined) {
        lastReloadAt = Number(saved)
      }
    } catch {
      // Storage can be blocked; continue without reading the last reload time.
    }

    const elapsed = currentTime - lastReloadAt
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < cooldownMs) {
      return
    }

    try {
      targetWindow.sessionStorage?.setItem(
        PRELOAD_RELOAD_STORAGE_KEY,
        String(currentTime),
      )
    } catch {
      // Storage can be blocked; still reload once to pick up the latest build.
    }

    event?.preventDefault?.()
    targetWindow.location?.reload?.()
  }

  targetWindow.addEventListener('vite:preloadError', handlePreloadError)

  return () => {
    targetWindow.removeEventListener('vite:preloadError', handlePreloadError)
  }
}
