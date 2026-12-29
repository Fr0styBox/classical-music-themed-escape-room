import { describe, it, expect } from 'vitest'
import {
  createSaveQueue,
  isSavedProgress,
  loadSolvedPuzzleIds,
  PROGRESS_LOCK_NAME,
  PROGRESS_STORAGE_KEY,
  PROGRESS_VERSION,
  resetSave,
  SAVE_RESULT,
  saveSolvedPuzzleIds,
} from './progressStorage'

function createStorage(initialValue) {
  let stored = initialValue

  return {
    getItem(key) {
      return key === PROGRESS_STORAGE_KEY ? stored : null
    },
    setItem(key, value) {
      if (key === PROGRESS_STORAGE_KEY) {
        stored = value
      }
    },
    removeItem(key) {
      if (key === PROGRESS_STORAGE_KEY) {
        stored = null
      }
    },
    getStored() {
      return stored
    },
  }
}

function createFakeLocks() {
  let held = false
  let lockNames = []
  let requestCount = 0
  let queue = Promise.resolve()

  return {
    async request(name, callback) {
      requestCount += 1
      lockNames.push(name)

      let release
      const previous = queue
      queue = new Promise((resolve) => {
        release = resolve
      })

      await previous
      held = true
      try {
        return await callback({ name })
      } finally {
        held = false
        release()
      }
    },
    isHeld() {
      return held
    },
    getLockNames() {
      return [...lockNames]
    },
    getRequestCount() {
      return requestCount
    },
  }
}

function savedProgress(overrides = {}) {
  return JSON.stringify({
    version: PROGRESS_VERSION,
    solvedPuzzleIds: ['key-signature'],
    ...overrides,
  })
}

describe('isSavedProgress', () => {
  it('accepts saves up to the current version', () => {
    const save = { solvedPuzzleIds: ['key-signature'] }

    expect(isSavedProgress({ ...save, version: 1 }, 2)).toBe(true)
    expect(isSavedProgress({ ...save, version: 2 }, 2)).toBe(true)
    expect(isSavedProgress({ ...save, version: 3 }, 2)).toBe(false)
  })

  it.each([
    ['0', 0],
    ['a string', '1'],
    ['not a whole number', 1.5],
    ['missing', undefined],
  ])('rejects a save whose version is %s', (_label, version) => {
    expect(isSavedProgress({ version, solvedPuzzleIds: [] }, 2)).toBe(false)
  })
})

describe('loadSolvedPuzzleIds', () => {
  it('returns an empty list when nothing has been saved', () => {
    const storage = createStorage(undefined)

    expect(loadSolvedPuzzleIds(storage)).toEqual([])
  })

  it('loads the solved puzzle IDs from a valid save', () => {
    const storage = createStorage(savedProgress())

    expect(loadSolvedPuzzleIds(storage)).toEqual(['key-signature'])
  })

  it('removes duplicate puzzle IDs from a save', () => {
    const storage = createStorage(
      savedProgress({ solvedPuzzleIds: ['key-signature', 'key-signature'] }),
    )

    expect(loadSolvedPuzzleIds(storage)).toEqual(['key-signature'])
  })

  it('starts fresh when the saved data is not valid JSON', () => {
    const storage = createStorage('oops')

    expect(loadSolvedPuzzleIds(storage)).toEqual([])
  })

  it.each([
    ['null', JSON.stringify(null)],
    ['an array', JSON.stringify(['key-signature'])],
    ['a string', JSON.stringify('key-signature')],
    ['a number', JSON.stringify(1)],
    ['a missing version', JSON.stringify({ solvedPuzzleIds: [] })],
    ['a different version', savedProgress({ version: PROGRESS_VERSION + 1 })],
    ['missing solvedPuzzleIds', JSON.stringify({ version: PROGRESS_VERSION })],
    [
      'a non-array solvedPuzzleIds',
      savedProgress({ solvedPuzzleIds: 'key-signature' }),
    ],
    ['a non-string puzzle ID', savedProgress({ solvedPuzzleIds: [123] })],
  ])('starts fresh when the save contains %s', (_label, value) => {
    const storage = createStorage(value)

    expect(loadSolvedPuzzleIds(storage)).toEqual([])
  })

  it('starts fresh when reading storage throws', () => {
    const storage = {
      getItem() {
        throw new Error('Storage is blocked')
      },
    }

    expect(loadSolvedPuzzleIds(storage)).toEqual([])
  })
})

describe('saveSolvedPuzzleIds', () => {
  it('saves a versioned list under the progress key', async () => {
    const storage = createStorage(undefined)

    expect(
      await saveSolvedPuzzleIds(['key-signature', 'piano-scales'], storage),
    ).toBe(SAVE_RESULT.SAVED)

    expect(JSON.parse(storage.getStored())).toEqual({
      version: PROGRESS_VERSION,
      solvedPuzzleIds: ['key-signature', 'piano-scales'],
    })
    expect(JSON.parse(storage.getStored())).toHaveProperty('version', 1)
  })

  it('round-trips through loadSolvedPuzzleIds', async () => {
    const storage = createStorage(undefined)

    await saveSolvedPuzzleIds(['key-signature'], storage)

    expect(loadSolvedPuzzleIds(storage)).toEqual(['key-signature'])
  })

  it('saves an empty list after a reset', async () => {
    const storage = createStorage(savedProgress())

    await saveSolvedPuzzleIds([], storage)

    expect(loadSolvedPuzzleIds(storage)).toEqual([])
  })

  it('reports that saving failed when reading storage throws', async () => {
    const storage = {
      getItem() {
        throw new Error('Storage is blocked')
      },
    }

    expect(await saveSolvedPuzzleIds(['key-signature'], storage)).toBe(
      SAVE_RESULT.FAILED,
    )
  })

  it('reports that saving failed when writing storage throws', async () => {
    const storage = {
      getItem() {
        return null
      },
      setItem() {
        throw new Error('Storage is full')
      },
    }

    expect(await saveSolvedPuzzleIds(['key-signature'], storage)).toBe(
      SAVE_RESULT.FAILED,
    )
  })

  it('gives saved, failed and newer save different results', () => {
    expect(new Set(Object.values(SAVE_RESULT)).size).toBe(3)
  })
})

describe('saving across game versions', () => {
  it('leaves a newer save untouched and reports it', async () => {
    const newerSave = savedProgress({ version: PROGRESS_VERSION + 1 })
    const storage = createStorage(newerSave)

    expect(await saveSolvedPuzzleIds(['piano-scales'], storage)).toBe(
      SAVE_RESULT.NEWER_SAVE,
    )
    expect(storage.getStored()).toBe(newerSave)
  })

  it('updates a save with the current version', async () => {
    const storage = createStorage(savedProgress())

    expect(await saveSolvedPuzzleIds(['piano-scales'], storage)).toBe(
      SAVE_RESULT.SAVED,
    )
    expect(JSON.parse(storage.getStored())).toEqual({
      version: PROGRESS_VERSION,
      solvedPuzzleIds: ['piano-scales'],
    })
  })

  it('replaces invalid JSON', async () => {
    const storage = createStorage('oops')

    expect(await saveSolvedPuzzleIds(['key-signature'], storage)).toBe(
      SAVE_RESULT.SAVED,
    )
    expect(JSON.parse(storage.getStored())).toEqual({
      version: PROGRESS_VERSION,
      solvedPuzzleIds: ['key-signature'],
    })
  })
})

describe('saving with Web Locks', () => {
  it('runs both the version check and the write inside the lock', async () => {
    const locks = createFakeLocks()
    const baseStorage = createStorage(savedProgress())
    const events = []
    const storage = {
      getItem(key) {
        events.push({ action: 'getItem', held: locks.isHeld() })
        return baseStorage.getItem(key)
      },
      setItem(key, value) {
        events.push({ action: 'setItem', held: locks.isHeld() })
        baseStorage.setItem(key, value)
      },
    }

    const result = await saveSolvedPuzzleIds(['piano-scales'], storage, locks)

    expect(result).toBe(SAVE_RESULT.SAVED)
    expect(locks.getLockNames()).toEqual([PROGRESS_LOCK_NAME])
    expect(events).toEqual([
      { action: 'getItem', held: true },
      { action: 'setItem', held: true },
    ])
    expect(locks.isHeld()).toBe(false)
  })

  it('leaves a newer save written while waiting for the lock untouched', async () => {
    const locks = createFakeLocks()
    const storage = createStorage(savedProgress())
    const newerSave = savedProgress({
      version: PROGRESS_VERSION + 1,
      solvedPuzzleIds: ['key-signature', 'rhythm-puzzle'],
    })

    let releaseNewerTab
    const newerTabHoldingLock = new Promise((resolve) => {
      releaseNewerTab = resolve
    })

    let enteredNewerTab
    const newerTabEntered = new Promise((resolve) => {
      enteredNewerTab = resolve
    })

    const newerTabSave = locks.request(PROGRESS_LOCK_NAME, async () => {
      enteredNewerTab()
      await newerTabHoldingLock
      storage.setItem(PROGRESS_STORAGE_KEY, newerSave)
    })

    await newerTabEntered

    const olderTabSave = saveSolvedPuzzleIds(['piano-scales'], storage, locks)

    releaseNewerTab()
    await newerTabSave

    expect(await olderTabSave).toBe(SAVE_RESULT.NEWER_SAVE)
    expect(storage.getStored()).toBe(newerSave)
  })

  it('still saves when navigator.locks is missing', async () => {
    const storage = createStorage(undefined)

    expect(await saveSolvedPuzzleIds(['key-signature'], storage, null)).toBe(
      SAVE_RESULT.SAVED,
    )
    expect(loadSolvedPuzzleIds(storage)).toEqual(['key-signature'])
  })

  it('reports failed when requesting the lock rejects', async () => {
    const storage = createStorage(undefined)
    const brokenLocks = {
      request() {
        return Promise.reject(new Error('Locks unavailable'))
      },
    }

    expect(
      await saveSolvedPuzzleIds(['key-signature'], storage, brokenLocks),
    ).toBe(SAVE_RESULT.FAILED)
  })
})

describe('resetSave', () => {
  const freshSave = { version: PROGRESS_VERSION, solvedPuzzleIds: [] }

  it('clears a save with the current version', async () => {
    const storage = createStorage(savedProgress())

    expect(await resetSave(undefined, storage)).toBe(SAVE_RESULT.SAVED)
    expect(JSON.parse(storage.getStored())).toEqual(freshSave)
  })

  it('leaves a newer save untouched unless told to delete it', async () => {
    const newerSave = savedProgress({ version: PROGRESS_VERSION + 1 })
    const storage = createStorage(newerSave)

    expect(await resetSave(undefined, storage)).toBe(SAVE_RESULT.NEWER_SAVE)
    expect(storage.getStored()).toBe(newerSave)
  })

  it('replaces a newer save with a fresh one that can be saved to', async () => {
    const storage = createStorage(
      savedProgress({ version: PROGRESS_VERSION + 1 }),
    )

    expect(await resetSave({ deleteNewerSave: true }, storage)).toBe(
      SAVE_RESULT.SAVED,
    )
    expect(JSON.parse(storage.getStored())).toEqual(freshSave)

    expect(await saveSolvedPuzzleIds(['key-signature'], storage)).toBe(
      SAVE_RESULT.SAVED,
    )
    expect(loadSolvedPuzzleIds(storage)).toEqual(['key-signature'])
  })

  it('removes a newer save and writes an empty save inside the same lock', async () => {
    const locks = createFakeLocks()
    const baseStorage = createStorage(
      savedProgress({ version: PROGRESS_VERSION + 1 }),
    )
    const events = []
    const storage = {
      getItem(key) {
        events.push({ action: 'getItem', held: locks.isHeld() })
        return baseStorage.getItem(key)
      },
      setItem(key, value) {
        events.push({ action: 'setItem', held: locks.isHeld() })
        baseStorage.setItem(key, value)
      },
      removeItem(key) {
        events.push({ action: 'removeItem', held: locks.isHeld() })
        baseStorage.removeItem(key)
      },
    }

    const result = await resetSave({ deleteNewerSave: true }, storage, locks)

    expect(result).toBe(SAVE_RESULT.SAVED)
    expect(locks.getRequestCount()).toBe(1)
    expect(locks.getLockNames()).toEqual([PROGRESS_LOCK_NAME])
    expect(events).toEqual([
      { action: 'removeItem', held: true },
      { action: 'getItem', held: true },
      { action: 'setItem', held: true },
    ])
    expect(JSON.parse(baseStorage.getStored())).toEqual(freshSave)
  })

  it('still resets when navigator.locks is missing', async () => {
    const storage = createStorage(
      savedProgress({ version: PROGRESS_VERSION + 1 }),
    )

    expect(await resetSave({ deleteNewerSave: true }, storage, null)).toBe(
      SAVE_RESULT.SAVED,
    )
    expect(JSON.parse(storage.getStored())).toEqual(freshSave)
  })

  it('reports that saving failed when storage is blocked', async () => {
    const blocked = () => {
      throw new Error('Storage is blocked')
    }
    const storage = { getItem: blocked, setItem: blocked, removeItem: blocked }

    expect(await resetSave({ deleteNewerSave: true }, storage)).toBe(
      SAVE_RESULT.FAILED,
    )
  })
})

describe('createSaveQueue', () => {
  it('saves the latest list and ignores results from earlier saves', async () => {
    const enqueue = createSaveQueue()
    const storage = createStorage(undefined)
    const reportedResults = []

    let releaseFirst
    const firstBlocked = new Promise((resolve) => {
      releaseFirst = resolve
    })

    const first = enqueue(
      async () => {
        await firstBlocked
        return SAVE_RESULT.FAILED
      },
      {
        skipIfStale: true,
        onLatestResult: (result) => reportedResults.push(result),
      },
    )

    const second = enqueue(
      () => saveSolvedPuzzleIds(['key-signature'], storage, null),
      {
        skipIfStale: true,
        onLatestResult: (result) => reportedResults.push(result),
      },
    )

    const third = enqueue(
      () =>
        saveSolvedPuzzleIds(['key-signature', 'piano-scales'], storage, null),
      {
        skipIfStale: true,
        onLatestResult: (result) => reportedResults.push(result),
      },
    )

    releaseFirst()
    await Promise.all([first, second, third])

    expect(loadSolvedPuzzleIds(storage)).toEqual([
      'key-signature',
      'piano-scales',
    ])
    expect(reportedResults).toEqual([SAVE_RESULT.SAVED])
  })

  it('reports failure when the latest save fails', async () => {
    const enqueue = createSaveQueue()
    const reportedResults = []
    const blockedStorage = {
      getItem() {
        throw new Error('Storage is blocked')
      },
    }

    await enqueue(
      () => saveSolvedPuzzleIds(['key-signature'], blockedStorage, null),
      {
        skipIfStale: true,
        onLatestResult: (result) => reportedResults.push(result),
      },
    )

    expect(reportedResults).toEqual([SAVE_RESULT.FAILED])
  })
})
