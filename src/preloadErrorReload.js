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
    let storage
    let lastReloadAt = Number.NaN

    try {
      storage = targetWindow.sessionStorage
      if (
        !storage ||
        typeof storage.getItem !== 'function' ||
        typeof storage.setItem !== 'function'
      ) {
        return
      }
      const saved = storage.getItem(PRELOAD_RELOAD_STORAGE_KEY)
      if (saved !== null && saved !== undefined) {
        lastReloadAt = Number(saved)
      }
    } catch {
      // Without reading sessionStorage, we can't enforce the cooldown, so don't reload.
      return
    }

    const elapsed = currentTime - lastReloadAt
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < cooldownMs) {
      return
    }

    try {
      storage.setItem(PRELOAD_RELOAD_STORAGE_KEY, String(currentTime))
    } catch {
      // Without saving the reload time, another failed load would reload forever.
      return
    }

    event?.preventDefault?.()
    targetWindow.location?.reload?.()
  }

  targetWindow.addEventListener('vite:preloadError', handlePreloadError)

  return () => {
    targetWindow.removeEventListener('vite:preloadError', handlePreloadError)
  }
}
