import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { get } from '../lib/api'
import type { LyricsResponse } from '../lib/types'
import { parseLyrics } from '../lib/lyrics'

/** Loads and parses a track's lyrics (cached across panels and the detail page). */
export function useLyrics(trackId: string | null | undefined, enabled = true) {
  const id = trackId ?? ''
  const query = useQuery({
    queryKey: ['lyrics', id],
    queryFn: () => get<LyricsResponse>(`/tracks/${encodeURIComponent(id)}/lyrics`),
    enabled: enabled && Boolean(id),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const parsed = useMemo(() => parseLyrics(query.data?.lyrics ?? ''), [query.data?.lyrics])
  return { ...query, parsed }
}
