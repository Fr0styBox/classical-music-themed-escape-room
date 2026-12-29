export const PROGRESS_STORAGE_KEY = 'classical-music-escape-room-progress'

// Keep this lock name the same across future save versions so an older tab
// and a newer tab wait for each other instead of racing on the save.
export const PROGRESS_LOCK_NAME = 'classical-music-escape-room-progress'

// Raise this when the save gains a field. Older saves are still loaded, so give
// the new field a default for when a save doesn't have it.
export const PROGRESS_VERSION = 1

export const SAVE_RESULT = {
  SAVED: 'saved',
  // Storage is blocked or full.
  FAILED: 'failed',
  // The stored save is from a newer version of the game, so it was left alone.
  NEWER_SAVE: 'newer-save',
}

// The tests pass currentVersion, to act as a later version of the game.
export function isSavedProgress(value, currentVersion = PROGRESS_VERSION) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Number.isInteger(value.version) &&
    value.version >= 1 &&
    value.version <= currentVersion &&
    Array.isArray(value.solvedPuzzleIds) &&
    value.solvedPuzzleIds.every((puzzleId) => typeof puzzleId === 'string')
  )
}

export function loadSolvedPuzzleIds(storage) {
  try {
    const store = storage ?? globalThis.localStorage
    const saved = store.getItem(PROGRESS_STORAGE_KEY)

    if (!saved) {
      return []
    }

    const parsed = JSON.parse(saved)

    if (!isSavedProgress(parsed)) {
      return []
    }

    return [...new Set(parsed.solvedPuzzleIds)]
  } catch {
    return []
  }
}

async function withProgressLock(operation, locks) {
  let lockManager

  try {
    lockManager = locks === undefined ? globalThis.navigator?.locks : locks
  } catch {
    lockManager = null
  }

  if (typeof lockManager?.request === 'function') {
    return lockManager.request(PROGRESS_LOCK_NAME, () => operation())
  }

  return operation()
}

function writeSolvedPuzzleIds(solvedPuzzleIds, storage) {
  try {
    const store = storage ?? globalThis.localStorage
    const saved = store.getItem(PROGRESS_STORAGE_KEY)
    let parsed

    try {
      parsed = JSON.parse(saved)
    } catch {
      // Invalid JSON contains no progress we can preserve.
    }

    if (
      typeof parsed?.version === 'number' &&
      parsed.version > PROGRESS_VERSION
    ) {
      return SAVE_RESULT.NEWER_SAVE
    }

    store.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        version: PROGRESS_VERSION,
        solvedPuzzleIds,
      }),
    )
    return SAVE_RESULT.SAVED
  } catch {
    // The game keeps working in memory if storage is blocked or full.
    return SAVE_RESULT.FAILED
  }
}

export async function saveSolvedPuzzleIds(solvedPuzzleIds, storage, locks) {
  try {
    return await withProgressLock(
      () => writeSolvedPuzzleIds(solvedPuzzleIds, storage),
      locks,
    )
  } catch {
    return SAVE_RESULT.FAILED
  }
}

// A newer save is left alone unless deleteNewerSave is true. Only pass that once
// the player has been warned that it will be deleted.
export async function resetSave(
  { deleteNewerSave = false } = {},
  storage,
  locks,
) {
  try {
    return await withProgressLock(() => {
      if (deleteNewerSave) {
        try {
          const store = storage ?? globalThis.localStorage
          store.removeItem(PROGRESS_STORAGE_KEY)
        } catch {
          // Storage is blocked, which saving reports below.
        }
      }

      return writeSolvedPuzzleIds([], storage)
    }, locks)
  } catch {
    return SAVE_RESULT.FAILED
  }
}

export function createSaveQueue() {
  let pending = Promise.resolve()
  let latestId = 0

  return function enqueue(task, { skipIfStale = false, onLatestResult } = {}) {
    const requestId = ++latestId

    const run = pending.then(async () => {
      if (skipIfStale && requestId !== latestId) {
        return null
      }

      const result = await task()

      if (requestId === latestId) {
        onLatestResult?.(result)
      }

      return result
    })

    pending = run.catch(() => {})
    return run
  }
}
