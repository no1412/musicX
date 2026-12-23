import { useCallback } from 'react'
import { errorMessage, get } from '../lib/api'
import type { AlbumDetail, ArtistDetail, Track } from '../lib/types'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'

/** Loads an album's tracks and starts playback (optionally shuffled). */
export function usePlayAlbum() {
  const toast = useUI((s) => s.toast)
  return useCallback(
    async (albumId: string, shuffle = false) => {
      try {
        const detail = await get<AlbumDetail>(`/albums/${encodeURIComponent(albumId)}`)
        if (!detail.tracks.length) {
          toast('这张专辑里没有可播放的歌曲')
          return
        }
        const player = usePlayer.getState()
        player.playQueue(detail.tracks, 0)
        if (shuffle) usePlayer.getState().toggleShuffle()
      } catch (err) {
        toast(errorMessage(err), 'error')
      }
    },
    [toast],
  )
}

/** Loads an artist's tracks and starts playback (optionally shuffled). */
export function usePlayArtist() {
  const toast = useUI((s) => s.toast)
  return useCallback(
    async (artistId: string, shuffle = false) => {
      try {
        const detail = await get<ArtistDetail>(`/artists/${encodeURIComponent(artistId)}`)
        if (!detail.tracks.length) {
          toast('这位歌手名下没有可播放的歌曲')
          return
        }
        const player = usePlayer.getState()
        player.playQueue(detail.tracks, 0)
        if (shuffle) usePlayer.getState().toggleShuffle()
      } catch (err) {
        toast(errorMessage(err), 'error')
      }
    },
    [toast],
  )
}

/** Plays a single track now, replacing the queue. */
export function usePlayNow() {
  const toast = useUI((s) => s.toast)
  return useCallback(
    (track: Track) => {
      try {
        usePlayer.getState().playTrack(track)
      } catch (err) {
        toast(errorMessage(err), 'error')
      }
    },
    [toast],
  )
}
