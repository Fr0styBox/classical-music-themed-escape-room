import { describe, expect, it, vi } from 'vitest'
import {
  PRELOAD_RELOAD_COOLDOWN_MS,
  PRELOAD_RELOAD_STORAGE_KEY,
  registerPreloadErrorReload,
} from './preloadErrorReload'

function createFakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial))

  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
  }
}

function createFakeWindow({ storage = createFakeStorage() } = {}) {
  const listeners = new Map()
  const reload = vi.fn()

  return {
    sessionStorage: storage,
    location: { reload },
    addEventListener(type, listener) {
      listeners.set(type, listener)
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) {
        listeners.delete(type)
      }
    },
    dispatch(type, event = {}) {
      const listener = listeners.get(type)
      if (listener) {
        listener(event)
      }
    },
    hasListener(type) {
      return listeners.has(type)
    },
  }
}

describe('registerPreloadErrorReload', () => {
  it('reloads on vite:preloadError and records the reload timestamp', () => {
    const storage = createFakeStorage()
    const fakeWindow = createFakeWindow({ storage })
    const event = { preventDefault: vi.fn() }

    registerPreloadErrorReload(fakeWindow, { now: () => 50_000 })
    fakeWindow.dispatch('vite:preloadError', event)

    expect(fakeWindow.location.reload).toHaveBeenCalledOnce()
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(storage.getItem(PRELOAD_RELOAD_STORAGE_KEY)).toBe('50000')
  })

  it('does not reload again within the 10-second cooldown', () => {
    const storage = createFakeStorage()
    const fakeWindow = createFakeWindow({ storage })
    let currentTime = 100_000

    registerPreloadErrorReload(fakeWindow, { now: () => currentTime })

    const firstEvent = { preventDefault: vi.fn() }
    fakeWindow.dispatch('vite:preloadError', firstEvent)
    expect(fakeWindow.location.reload).toHaveBeenCalledTimes(1)
    expect(firstEvent.preventDefault).toHaveBeenCalledOnce()

    currentTime += PRELOAD_RELOAD_COOLDOWN_MS - 1
    const secondEvent = { preventDefault: vi.fn() }
    fakeWindow.dispatch('vite:preloadError', secondEvent)
    expect(fakeWindow.location.reload).toHaveBeenCalledTimes(1)
    expect(secondEvent.preventDefault).not.toHaveBeenCalled()
  })

  it('reloads again after the 10-second cooldown has elapsed', () => {
    const storage = createFakeStorage()
    const fakeWindow = createFakeWindow({ storage })
    let currentTime = 100_000

    registerPreloadErrorReload(fakeWindow, { now: () => currentTime })

    fakeWindow.dispatch('vite:preloadError', { preventDefault: vi.fn() })
    expect(fakeWindow.location.reload).toHaveBeenCalledTimes(1)

    currentTime += PRELOAD_RELOAD_COOLDOWN_MS
    fakeWindow.dispatch('vite:preloadError', { preventDefault: vi.fn() })
    expect(fakeWindow.location.reload).toHaveBeenCalledTimes(2)
    expect(storage.getItem(PRELOAD_RELOAD_STORAGE_KEY)).toBe(
      String(100_000 + PRELOAD_RELOAD_COOLDOWN_MS),
    )
  })

  it('ignores corrupted or future timestamps in sessionStorage', () => {
    const corruptedStorage = createFakeStorage({
      [PRELOAD_RELOAD_STORAGE_KEY]: 'not-a-timestamp',
    })
    const fakeWindowA = createFakeWindow({ storage: corruptedStorage })
    registerPreloadErrorReload(fakeWindowA, { now: () => 20_000 })
    fakeWindowA.dispatch('vite:preloadError', { preventDefault: vi.fn() })
    expect(fakeWindowA.location.reload).toHaveBeenCalledOnce()

    const futureStorage = createFakeStorage({
      [PRELOAD_RELOAD_STORAGE_KEY]: '999999',
    })
    const fakeWindowB = createFakeWindow({ storage: futureStorage })
    registerPreloadErrorReload(fakeWindowB, { now: () => 20_000 })
    fakeWindowB.dispatch('vite:preloadError', { preventDefault: vi.fn() })
    expect(fakeWindowB.location.reload).toHaveBeenCalledOnce()
  })

  it("doesn't reload when sessionStorage is blocked", () => {
    const blockedStorage = {
      getItem() {
        throw new Error('Storage is blocked')
      },
      setItem() {
        throw new Error('Storage is blocked')
      },
    }
    const fakeWindow = createFakeWindow({ storage: blockedStorage })
    const event = { preventDefault: vi.fn() }

    registerPreloadErrorReload(fakeWindow, { now: () => 30_000 })
    expect(() => fakeWindow.dispatch('vite:preloadError', event)).not.toThrow()
    expect(fakeWindow.location.reload).not.toHaveBeenCalled()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it("doesn't reload when accessing sessionStorage throws", () => {
    const fakeWindow = createFakeWindow()
    Object.defineProperty(fakeWindow, 'sessionStorage', {
      get() {
        throw new Error('SecurityError')
      },
    })
    const event = { preventDefault: vi.fn() }

    registerPreloadErrorReload(fakeWindow, { now: () => 30_000 })
    expect(() => fakeWindow.dispatch('vite:preloadError', event)).not.toThrow()
    expect(fakeWindow.location.reload).not.toHaveBeenCalled()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it("doesn't reload when sessionStorage.setItem throws", () => {
    const errors = [
      Object.assign(new Error('Storage is blocked'), {
        name: 'SecurityError',
      }),
      Object.assign(new Error('Storage quota exceeded'), {
        name: 'QuotaExceededError',
      }),
    ]

    for (const error of errors) {
      const storage = {
        getItem() {
          return null
        },
        setItem() {
          throw error
        },
      }
      const fakeWindow = createFakeWindow({ storage })
      const event = { preventDefault: vi.fn() }

      registerPreloadErrorReload(fakeWindow, { now: () => 30_000 })
      expect(() =>
        fakeWindow.dispatch('vite:preloadError', event),
      ).not.toThrow()
      expect(fakeWindow.location.reload).not.toHaveBeenCalled()
      expect(event.preventDefault).not.toHaveBeenCalled()
    }
  })

  it("doesn't reload when sessionStorage.getItem throws", () => {
    const setItem = vi.fn()
    const storage = {
      getItem() {
        throw new Error('SecurityError')
      },
      setItem,
    }
    const fakeWindow = createFakeWindow({ storage })
    const event = { preventDefault: vi.fn() }

    registerPreloadErrorReload(fakeWindow, { now: () => 30_000 })
    expect(() => fakeWindow.dispatch('vite:preloadError', event)).not.toThrow()
    expect(setItem).not.toHaveBeenCalled()
    expect(fakeWindow.location.reload).not.toHaveBeenCalled()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it("doesn't reload when sessionStorage is missing or incomplete", () => {
    const cases = [
      () => {
        const fakeWindow = createFakeWindow()
        delete fakeWindow.sessionStorage
        return fakeWindow
      },
      () => createFakeWindow({ storage: null }),
      () => createFakeWindow({ storage: { getItem: () => null } }),
      () => createFakeWindow({ storage: { setItem: vi.fn() } }),
    ]

    for (const makeWindow of cases) {
      const fakeWindow = makeWindow()
      const event = { preventDefault: vi.fn() }

      registerPreloadErrorReload(fakeWindow, { now: () => 30_000 })
      expect(() =>
        fakeWindow.dispatch('vite:preloadError', event),
      ).not.toThrow()
      expect(fakeWindow.location.reload).not.toHaveBeenCalled()
      expect(event.preventDefault).not.toHaveBeenCalled()
    }
  })

  it('returns an unregister function that removes the listener', () => {
    const fakeWindow = createFakeWindow()
    const unregister = registerPreloadErrorReload(fakeWindow)

    expect(fakeWindow.hasListener('vite:preloadError')).toBe(true)
    unregister()
    expect(fakeWindow.hasListener('vite:preloadError')).toBe(false)
  })
})
