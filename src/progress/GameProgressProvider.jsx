import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import rooms from '../data/rooms'
import { isRoomUnlocked as isRoomUnlockedInCore } from './progress'
import {
  createSaveQueue,
  loadSolvedPuzzleIds,
  resetSave,
  SAVE_RESULT,
  saveSolvedPuzzleIds,
} from './progressStorage'
import GameProgressContext from './useGameProgress'

function GameProgressProvider({ children }) {
  const [solvedPuzzleIds, setSolvedPuzzleIds] = useState(loadSolvedPuzzleIds)
  const [saveResult, setSaveResult] = useState(SAVE_RESULT.SAVED)
  const [enqueueSave] = useState(createSaveQueue)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    enqueueSave(() => saveSolvedPuzzleIds(solvedPuzzleIds), {
      skipIfStale: true,
      onLatestResult: (result) => {
        if (isMountedRef.current) {
          setSaveResult(result)
        }
      },
    })
  }, [enqueueSave, solvedPuzzleIds])

  const solve = useCallback((puzzleId) => {
    setSolvedPuzzleIds((current) =>
      current.includes(puzzleId) ? current : [...current, puzzleId],
    )
  }, [])

  const reset = useCallback(
    async (options) => {
      const result = await enqueueSave(() => resetSave(options), {
        onLatestResult: (latestResult) => {
          if (isMountedRef.current) {
            setSaveResult(latestResult)
          }
        },
      })

      // Another tab may have saved from a newer version since the last save here.
      // That save isn't cleared, so don't make it look as if it was.
      if (isMountedRef.current && result !== SAVE_RESULT.NEWER_SAVE) {
        setSolvedPuzzleIds([])
      }

      return result
    },
    [enqueueSave],
  )

  const value = useMemo(() => {
    const isSolved = (puzzleId) => solvedPuzzleIds.includes(puzzleId)

    const isRoomUnlocked = (roomId) => {
      // Keep every room open in development so rooms can be built without
      // playing through the earlier ones first. Only this hook skips the locks;
      // the core rules and the production build still enforce them.
      if (import.meta.env.DEV) {
        return true
      }

      return isRoomUnlockedInCore(rooms, roomId, solvedPuzzleIds)
    }

    return { saveResult, isRoomUnlocked, isSolved, solve, reset }
  }, [saveResult, solvedPuzzleIds, solve, reset])

  return (
    <GameProgressContext.Provider value={value}>
      {children}
    </GameProgressContext.Provider>
  )
}

export default GameProgressProvider
