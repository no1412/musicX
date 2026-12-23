import type { QueryClient } from '@tanstack/react-query'

// Query-key roots that show library content. Toggling a favorite or editing a
// playlist can affect any of them, so components invalidate the whole group.
const LIBRARY_KEYS = new Set(['home', 'tracks', 'track', 'favorites', 'history', 'albums', 'album', 'artists', 'artist', 'playlists', 'playlist', 'search'])

/** Invalidates all library-content queries (tracks, albums, playlists, home …). */
export function invalidateLibrary(qc: QueryClient): Promise<void> {
  return qc.invalidateQueries({
    predicate: (query) => LIBRARY_KEYS.has(String(query.queryKey[0])),
  })
}

/** Invalidates playlist lists and one playlist detail. */
export function invalidatePlaylists(qc: QueryClient, playlistId?: string): Promise<void> {
  const tasks: Promise<unknown>[] = [
    qc.invalidateQueries({ queryKey: ['playlists'] }),
    qc.invalidateQueries({ queryKey: ['home'] }),
  ]
  if (playlistId) tasks.push(qc.invalidateQueries({ queryKey: ['playlist', playlistId] }))
  return Promise.all(tasks).then(() => undefined)
}
