import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Play, Search } from 'lucide-react'
import { errorMessage, get, qs } from '../lib/api'
import type { SearchResult } from '../lib/types'
import { usePlayer } from '../stores/player'
import { AlbumGrid, ArtistGrid, SectionHeader } from '../components/cards'
import { TrackTable } from '../components/TrackTable'
import { EmptyState, ErrorState, PageLoader } from '../components/ui'

export function SearchPage() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim()

  const query = useQuery({
    queryKey: ['search', q],
    queryFn: () => get<SearchResult>(`/search${qs({ q, limit: 30 })}`),
    enabled: Boolean(q),
    placeholderData: (prev) => prev,
  })

  if (!q) {
    return (
      <EmptyState
        icon={<Search size={32} />}
        title="搜索你的音乐库"
        description="在顶部搜索框输入歌曲名、专辑名或歌手名，按回车开始搜索。"
      />
    )
  }

  const data = query.data
  const noResults = data && data.tracks.length === 0 && data.albums.length === 0 && data.artists.length === 0

  return (
    <div>
      <div className="mb-7">
        <h1 className="page-title">搜索结果</h1>
        <p className="mt-1 text-sm text-mute">关键词“{q}”</p>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在搜索…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : noResults ? (
        <EmptyState
          icon={<Search size={32} />}
          title="没有找到相关内容"
          description="换一个关键词试试，或检查拼写。搜索范围仅限你有权限访问的媒体库。"
        />
      ) : data ? (
        <div className="space-y-10">
          {data.tracks.length > 0 ? (
            <section>
              <SectionHeader
                title={`歌曲 · ${data.tracks.length}`}
                subtitle={
                  data.tracks.length >= 30
                    ? '最多显示前 30 首'
                    : undefined
                }
              />
              <div className="mb-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary !py-2 text-xs"
                  onClick={() => {
                    usePlayer.getState().playQueue(data.tracks, 0)
                  }}
                >
                  <Play size={14} fill="currentColor" />
                  播放全部结果
                </button>
                <Link to={`/songs?q=${encodeURIComponent(q)}`} className="btn-secondary !py-2 text-xs">
                  在歌曲列表中查看全部
                </Link>
              </div>
              <TrackTable tracks={data.tracks} showAlbum />
            </section>
          ) : null}

          {data.albums.length > 0 ? (
            <section>
              <SectionHeader title={`专辑 · ${data.albums.length}`} to={`/albums?q=${encodeURIComponent(q)}`} />
              <AlbumGrid albums={data.albums} />
            </section>
          ) : null}

          {data.artists.length > 0 ? (
            <section>
              <SectionHeader title={`歌手 · ${data.artists.length}`} to={`/artists?q=${encodeURIComponent(q)}`} />
              <ArtistGrid artists={data.artists} />
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
