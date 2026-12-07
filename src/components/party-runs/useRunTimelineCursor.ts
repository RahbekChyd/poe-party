import { useState } from 'react'

export type TimelineInterval = { start: number; end: number }
export type TimelineVisit = TimelineInterval & { mapIndex: number; area: string; level?: number }

export function visitAtTime<T extends TimelineInterval>(visits: readonly T[], time: number | undefined): T | undefined {
  return time === undefined ? undefined : visits.find(visit => visit.start <= time && time < visit.end)
}

export function useRunTimelineCursor() {
  const [previewTime, preview] = useState<number>()
  const [pinnedTime, setPinnedTime] = useState<number>()

  function pin(time: number) {
    preview(undefined)
    setPinnedTime(time)
  }

  function clear() {
    preview(undefined)
    setPinnedTime(undefined)
  }

  return { time: previewTime ?? pinnedTime, pinnedTime, preview, pin, clear }
}

export type RunTimelineCursor = ReturnType<typeof useRunTimelineCursor>
