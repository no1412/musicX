import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Database, HardDrive, Plus, RefreshCw, ShieldCheck } from 'lucide-react'
import { errorMessage, get, post } from '../../lib/api'
import { formatBytes, formatDateTime, relativeTime } from '../../lib/format'
import type { BackupInfo, BackupListResponse } from '../../lib/types'
import { useUI } from '../../stores/ui'
import { EmptyState, ErrorState, PageLoader, Spinner } from '../../components/ui'

export function AdminBackupsPage() {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const [confirming, setConfirming] = useState(false)

  const backups = useQuery({
    queryKey: ['admin', 'backups'],
    queryFn: () => get<BackupListResponse>('/admin/backups'),
  })

  const create = useMutation({
    mutationFn: () => post<BackupInfo>('/admin/backups'),
    onSuccess: (info) => {
      toast(`备份已创建：${info.name}`, 'success')
      setConfirming(false)
      void qc.invalidateQueries({ queryKey: ['admin', 'backups'] })
    },
    onError: (err) => {
      toast(errorMessage(err), 'error')
      setConfirming(false)
    },
  })

  const items = backups.data?.items ?? []
  const totalSize = items.reduce((sum, b) => sum + b.size_bytes, 0)

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-cream">数据备份</h2>
          <p className="mt-1 text-sm text-mute">备份包含用户、媒体库索引、歌单、收藏、播放记录与进度，不包含音乐文件本身（音乐文件保留在只读媒体目录中）</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" onClick={() => void backups.refetch()} disabled={backups.isFetching}>
            <RefreshCw size={15} className={backups.isFetching ? 'animate-spin' : ''} />
            刷新
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={create.isPending}
            onClick={() => {
              if (!confirming) {
                setConfirming(true)
                window.setTimeout(() => setConfirming(false), 4000)
                return
              }
              create.mutate()
            }}
          >
            {create.isPending ? <Spinner className="h-4 w-4" /> : <Plus size={16} />}
            {confirming ? '再次点击确认创建' : '立即备份'}
          </button>
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card flex items-center gap-3.5 p-4">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
            <Database size={19} />
          </span>
          <div>
            <div className="text-xl font-bold tabular-nums leading-tight text-cream">{items.length}</div>
            <div className="text-xs text-mute">份备份</div>
          </div>
        </div>
        <div className="card flex items-center gap-3.5 p-4">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
            <HardDrive size={19} />
          </span>
          <div>
            <div className="text-xl font-bold tabular-nums leading-tight text-cream">{formatBytes(totalSize)}</div>
            <div className="text-xs text-mute">占用空间</div>
          </div>
        </div>
        <div className="card flex items-center gap-3.5 p-4">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
            <ShieldCheck size={19} />
          </span>
          <div>
            <div className="text-sm font-semibold leading-tight text-cream">VACUUM INTO · 一致性快照</div>
            <div className="mt-0.5 text-xs text-mute">WAL 模式下在线安全备份</div>
          </div>
        </div>
      </div>

      {backups.isLoading ? (
        <PageLoader label="正在加载备份列表…" />
      ) : backups.isError ? (
        <ErrorState message={errorMessage(backups.error)} onRetry={() => void backups.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Database size={32} />}
          title="还没有备份"
          description="点击「立即备份」会在数据目录的 backups/ 下生成一份完整的 SQLite 数据库快照。建议在批量修改元数据、升级版本或删除媒体库前先备份。"
        />
      ) : (
        <div className="card divide-y divide-ink-800/80">
          {items.map((b) => (
            <div key={b.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-ink-800 text-amber-400">
                  <Database size={16} />
                </span>
                <div className="min-w-0">
                  <div className="truncate font-mono text-sm text-cream">{b.name}</div>
                  <div className="mt-0.5 text-xs text-mute" title={formatDateTime(b.created_at)}>
                    {formatDateTime(b.created_at)} · {relativeTime(b.created_at)}
                  </div>
                </div>
              </div>
              <span className="chip flex-none bg-ink-700 tabular-nums text-sand">{formatBytes(b.size_bytes)}</span>
            </div>
          ))}
        </div>
      )}

      <section className="mt-8 rounded-2xl border border-ink-700/70 bg-ink-850/60 p-5 text-sm leading-relaxed text-mute">
        <h2 className="mb-2 text-sm font-semibold text-cream">如何保存与恢复备份</h2>
        <p>
          备份文件位于容器内 <span className="font-mono text-sand">/data/backups/</span>，对应 docker-compose 中挂载到宿主机数据目录（默认{' '}
          <span className="font-mono text-sand">./data</span>）下的 <span className="font-mono text-sand">backups/</span> 子目录。直接把
          <span className="font-mono text-sand"> .db</span> 文件复制到其他位置即可异地保存。
        </p>
        <p className="mt-2">
          恢复时先停止 MusicX 容器，用备份文件替换数据目录中的 <span className="font-mono text-sand">musicx.db</span>，并同时删除同目录下的{' '}
          <span className="font-mono text-sand">musicx.db-wal</span> 与 <span className="font-mono text-sand">musicx.db-shm</span>（如果存在），再重新启动容器即可。
        </p>
      </section>
    </div>
  )
}
