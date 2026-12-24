import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, FolderOpen, Library as LibraryIcon, ListChecks, Loader2, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react'
import { del, errorMessage, get, patch, post } from '../../lib/api'
import { formatDateTime, formatTime, relativeTime } from '../../lib/format'
import { invalidateLibrary } from '../../lib/invalidate'
import type { Library, ScanDetail, ScanFrequency, ScanJob, ScanListResponse, User } from '../../lib/types'
import { useUI } from '../../stores/ui'
import { ConfirmDialog, EmptyState, ErrorState, Field, Modal, PageLoader, Spinner } from '../../components/ui'

const SCAN_FREQUENCIES: { value: ScanFrequency; label: string }[] = [
  { value: 'off', label: '不启用（仅手动扫描）' },
  { value: 'realtime', label: '实时（监听文件变化自动扫描）' },
  { value: '30m', label: '每 30 分钟' },
  { value: '6h', label: '每 6 小时' },
  { value: '12h', label: '每 12 小时' },
  { value: '24h', label: '每 24 小时' },
]

const FREQUENCY_SHORT: Record<ScanFrequency, string> = {
  off: '不启用',
  realtime: '实时监听',
  '30m': '每 30 分钟',
  '6h': '每 6 小时',
  '12h': '每 12 小时',
  '24h': '每 24 小时',
}

function isActive(job: ScanJob): boolean {
  return job.status === 'running' || job.status === 'queued'
}

function StatusChip({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    completed: { label: '已完成', cls: 'bg-emerald-500/15 text-emerald-300' },
    failed: { label: '失败', cls: 'bg-rose-500/15 text-rose-300' },
    running: { label: '扫描中', cls: 'bg-amber-500/15 text-amber-300' },
    queued: { label: '排队中', cls: 'bg-ink-700 text-sand' },
  }
  const info = map[status] ?? { label: status, cls: 'bg-ink-700 text-sand' }
  return (
    <span className={`chip ${info.cls}`}>
      {status === 'running' ? <Loader2 size={12} className="animate-spin" /> : null}
      {info.label}
    </span>
  )
}

function ProgressCard({ job }: { job: ScanJob }) {
  const pct = job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0
  const indeterminate = job.total === 0
  return (
    <div className="card relative overflow-hidden p-5">
      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-amber-500/10 blur-3xl" />
      <div className="relative">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
              {isActive(job) ? <Loader2 size={18} className="animate-spin" /> : <LibraryIcon size={18} />}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-cream">正在扫描「{job.library_name || '媒体库'}」</div>
              <div className="text-xs text-mute">开始于 {formatDateTime(job.started_at || job.created_at)}</div>
            </div>
          </div>
          <StatusChip status={job.status} />
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs text-sand">
            <span>
              {job.total > 0 ? `已处理 ${job.processed} / ${job.total}` : '正在统计文件…'}
              {job.current_path ? <span className="ml-2 hidden text-mute sm:inline">· {job.current_path}</span> : null}
            </span>
            <span className="tabular-nums text-amber-300">{indeterminate ? '—' : `${pct}%`}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-ink-700">
            <div
              className={`h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-500 ${indeterminate ? 'w-1/3 animate-pulse' : ''}`}
              style={indeterminate ? undefined : { width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
          {[
            { label: '新增', value: job.added, cls: 'text-emerald-300' },
            { label: '更新', value: job.updated, cls: 'text-sky-300' },
            { label: '跳过', value: job.skipped, cls: 'text-sand' },
            { label: '失效', value: job.missing, cls: 'text-amber-300' },
            { label: '错误', value: job.errors, cls: job.errors > 0 ? 'text-rose-300' : 'text-mute' },
            { label: '已处理', value: job.processed, cls: 'text-cream' },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-ink-900/60 px-2 py-2">
              <div className={`text-base font-bold tabular-nums ${s.cls}`}>{s.value}</div>
              <div className="text-[11px] text-mute">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function LibraryRow({
  lib,
  scanning,
  saving,
  ordinaryUsers,
  grantedUsers,
  onSaveName,
  onSaveFrequency,
  onSaveGrantAll,
  onScan,
  onDelete,
}: {
  lib: Library
  scanning: boolean
  saving: boolean
  ordinaryUsers: number
  grantedUsers: number
  onSaveName: (name: string) => Promise<boolean>
  onSaveFrequency: (frequency: ScanFrequency) => Promise<boolean>
  onSaveGrantAll: (grant: boolean) => Promise<boolean>
  onScan: () => void
  onDelete: () => void
}) {
  const [name, setName] = useState(lib.name)
  const [freq, setFreq] = useState<ScanFrequency>(lib.scan_frequency ?? 'off')
  const grantRef = useRef<HTMLInputElement>(null)
  const publicVisible = Boolean(lib.grant_all_users)
  const partialGrant = !publicVisible && grantedUsers > 0 && grantedUsers < ordinaryUsers

  useEffect(() => {
    setName(lib.name)
  }, [lib.name])
  useEffect(() => {
    setFreq(lib.scan_frequency ?? 'off')
  }, [lib.scan_frequency])
  useEffect(() => {
    if (grantRef.current) grantRef.current.indeterminate = partialGrant
  }, [partialGrant])

  const trimmed = name.trim()
  const nameDirty = trimmed !== lib.name

  const commitName = async () => {
    if (!nameDirty || saving) return
    if (!trimmed) {
      setName(lib.name)
      return
    }
    const ok = await onSaveName(trimmed)
    if (!ok) setName(lib.name)
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
          <FolderOpen size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input h-9 w-full max-w-[280px] !py-1.5 text-sm font-semibold"
              value={name}
              maxLength={80}
              aria-label={`媒体库名称 ${lib.name}`}
              title="修改后按回车或点击别处即可保存"
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.blur()
                } else if (e.key === 'Escape') {
                  setName(lib.name)
                  e.currentTarget.blur()
                }
              }}
            />
            {saving ? (
              <span className="flex items-center gap-1 text-[11px] text-amber-300">
                <Loader2 size={12} className="animate-spin" />
                保存中…
              </span>
            ) : nameDirty ? (
              <span className="text-[11px] text-amber-300">按回车或失焦保存</span>
            ) : null}
            {scanning ? (
              <span className="chip bg-amber-500/15 text-amber-300">
                <Loader2 size={11} className="animate-spin" />
                扫描中
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 break-all font-mono text-[11px] text-mute">{lib.root_path}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mute">
            <span>
              <span className="font-semibold text-cream">{lib.track_count}</span> 首歌曲
            </span>
            <span>添加于 {formatDateTime(lib.created_at)}</span>
            <span>
              {publicVisible
                ? '所有普通用户可见（无需单独授权）'
                : ordinaryUsers === 0
                  ? '还没有普通用户账号'
                  : grantedUsers === 0
                    ? '仅管理员可用'
                    : grantedUsers >= ordinaryUsers
                      ? `已单独授权全部 ${ordinaryUsers} 位普通用户`
                      : `已单独授权 ${grantedUsers} / ${ordinaryUsers} 位普通用户`}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pl-[52px] lg:flex-none lg:pl-0">
        <label
          className="flex items-center gap-2 text-xs text-mute"
          title="勾选后所有普通用户（包括之后新建的用户）无需单独授权即可访问此媒体库"
        >
          <input
            ref={grantRef}
            type="checkbox"
            className="h-4 w-4 accent-amber-500"
            checked={publicVisible}
            disabled={saving}
            aria-label={`「${lib.name}」是否对普通用户可见`}
            onChange={(e) => {
              const next = e.target.checked
              void onSaveGrantAll(next)
            }}
          />
          <span className="whitespace-nowrap">普通用户可见</span>
        </label>
        <label className="flex items-center gap-2 text-xs text-mute">
          <span className="whitespace-nowrap">自动扫描</span>
          <select
            className="input h-9 w-auto min-w-[128px] !py-1.5 text-xs"
            value={freq}
            disabled={saving}
            aria-label={`「${lib.name}」自动扫描频率`}
            onChange={(e) => {
              const next = e.target.value as ScanFrequency
              setFreq(next)
              void onSaveFrequency(next).then((ok) => {
                if (!ok) setFreq(lib.scan_frequency ?? 'off')
              })
            }}
          >
            {SCAN_FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>
                {FREQUENCY_SHORT[f.value]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn-primary !px-3.5 !py-2 text-xs"
          disabled={scanning || saving}
          onClick={onScan}
        >
          {scanning ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          立即扫描
        </button>
        <button
          type="button"
          className="btn-ghost !px-3 !py-2 text-xs hover:!text-rose-300"
          disabled={scanning || saving}
          onClick={onDelete}
        >
          <Trash2 size={13} />
          删除
        </button>
      </div>
    </div>
  )
}

type LibraryUpdate = { id: string; name?: string; scan_frequency?: ScanFrequency; grant_all_users?: boolean }

export function AdminLibrariesPage() {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)

  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [rootPath, setRootPath] = useState('')
  const [grantAll, setGrantAll] = useState(true)
  const [createFreq, setCreateFreq] = useState<ScanFrequency>('off')
  const [formError, setFormError] = useState('')

  const [deleteTarget, setDeleteTarget] = useState<Library | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)

  const libs = useQuery({
    queryKey: ['admin', 'libraries'],
    queryFn: () => get<{ items: Library[] }>('/admin/libraries'),
  })

  const users = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => get<{ items: User[] }>('/admin/users'),
  })

  const ordinaryUsers = (users.data?.items ?? []).filter((u) => u.role !== 'admin')

  const scans = useQuery({
    queryKey: ['admin', 'scans'],
    queryFn: () => get<ScanListResponse>('/admin/scans?limit=15'),
    refetchInterval: (q) => {
      const d = q.state.data
      const running = Boolean(d?.active_library) || Boolean(d?.items?.some(isActive))
      return running ? 1500 : false
    },
  })

  const activeJobs = (scans.data?.items ?? []).filter(isActive)
  const scanning = activeJobs.length > 0 || Boolean(scans.data?.active_library)

  const wasScanning = useRef(false)
  useEffect(() => {
    if (!scans.data) return
    const prev = wasScanning.current
    wasScanning.current = scanning
    if (prev && !scanning) {
      const last = scans.data.items[0]
      if (last?.status === 'failed') toast(`扫描失败：${last.message || '请查看错误详情'}`, 'error')
      else toast('扫描完成，音乐库已更新', 'success')
      void invalidateLibrary(qc)
      void qc.invalidateQueries({ queryKey: ['admin', 'libraries'] })
      void qc.invalidateQueries({ queryKey: ['me'] })
    }
  }, [scanning, scans.data, qc, toast])

  const detail = useQuery({
    queryKey: ['admin', 'scan', detailId],
    queryFn: () => get<ScanDetail>(`/admin/scans/${encodeURIComponent(detailId!)}`),
    enabled: Boolean(detailId),
  })

  const refreshAdmin = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'libraries'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'scans'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    void qc.invalidateQueries({ queryKey: ['me'] })
  }

  const create = useMutation({
    mutationFn: () =>
      post<Library>('/admin/libraries', {
        name: name.trim(),
        root_path: rootPath.trim(),
        grant_all_users: grantAll,
        scan_frequency: createFreq,
      }),
    onSuccess: (lib) => {
      toast(`已添加媒体库「${lib.name}」`, 'success')
      setCreateOpen(false)
      setName('')
      setRootPath('')
      setCreateFreq('off')
      refreshAdmin()
    },
    onError: (err) => setFormError(errorMessage(err)),
  })

  const update = useMutation({
    mutationFn: (vars: LibraryUpdate) => {
      const payload: Record<string, unknown> = {}
      if (vars.name !== undefined) payload.name = vars.name
      if (vars.scan_frequency !== undefined) payload.scan_frequency = vars.scan_frequency
      if (vars.grant_all_users !== undefined) payload.grant_all_users = vars.grant_all_users
      return patch<Library>(`/admin/libraries/${encodeURIComponent(vars.id)}`, payload)
    },
    onSuccess: (lib, vars) => {
      if (vars.grant_all_users !== undefined) {
        toast(
          vars.grant_all_users ? `「${lib.name}」已授权给普通用户（无需单独授权）` : `已取消「${lib.name}」的普通用户可见授权`,
          'success',
        )
      } else if (vars.scan_frequency !== undefined) {
        toast(`「${lib.name}」自动扫描已设为「${FREQUENCY_SHORT[lib.scan_frequency] ?? lib.scan_frequency}」`, 'success')
      } else {
        toast(`媒体库名称已更新为「${lib.name}」`, 'success')
      }
      refreshAdmin()
    },
    onError: (err) => {
      toast(errorMessage(err), 'error')
      refreshAdmin()
    },
  })

  const remove = useMutation({
    mutationFn: (id: string) => del<void>(`/admin/libraries/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast('媒体库已删除', 'success')
      setDeleteTarget(null)
      refreshAdmin()
      void invalidateLibrary(qc)
    },
    onError: (err) => {
      toast(errorMessage(err), 'error')
      setDeleteTarget(null)
    },
  })

  const startScan = useMutation({
    mutationFn: (id: string) => post<ScanJob>(`/admin/libraries/${encodeURIComponent(id)}/scan`),
    onSuccess: (job) => {
      toast(`已开始扫描「${job.library_name || '媒体库'}」`, 'success')
      refreshAdmin()
    },
    onError: (err) => {
      toast(errorMessage(err), 'error')
      refreshAdmin()
    },
  })

  const scanAll = useMutation({
    mutationFn: () => post<{ items: ScanJob[]; count: number }>('/admin/libraries/scan-all'),
    onSuccess: (res) => {
      if (res.count > 0) toast(`已加入扫描队列：将依次扫描 ${res.count} 个媒体库`, 'success')
      else toast('没有可扫描的媒体库（可能已在扫描或排队中）', 'info')
      refreshAdmin()
    },
    onError: (err) => {
      toast(errorMessage(err), 'error')
      refreshAdmin()
    },
  })

  const libraries = libs.data?.items ?? []
  const recentJobs = scans.data?.items ?? []

  const openCreate = () => {
    setName('')
    setRootPath('')
    setGrantAll(true)
    setCreateFreq('off')
    setFormError('')
    setCreateOpen(true)
  }

  const saveName = async (lib: Library, nextName: string): Promise<boolean> => {
    if (nextName === lib.name) return true
    if (!nextName) {
      toast('媒体库名称不能为空', 'error')
      return false
    }
    if (nextName.length > 80) {
      toast('媒体库名称不能超过 80 个字符', 'error')
      return false
    }
    try {
      await update.mutateAsync({ id: lib.id, name: nextName })
      return true
    } catch {
      return false
    }
  }

  const saveFrequency = async (lib: Library, next: ScanFrequency): Promise<boolean> => {
    if (next === (lib.scan_frequency ?? 'off')) return true
    try {
      await update.mutateAsync({ id: lib.id, scan_frequency: next })
      return true
    } catch {
      return false
    }
  }

  const saveGrantAllUsers = async (lib: Library, next: boolean): Promise<boolean> => {
    try {
      await update.mutateAsync({ id: lib.id, grant_all_users: next })
      return true
    } catch {
      return false
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-cream">媒体库与扫描</h2>
          <p className="mt-1 text-sm text-mute">媒体库只读挂载到容器内的目录（例如 /media/music），MusicX 不会修改或删除你的音乐文件；名称、普通用户授权与自动扫描频率可直接在上方列表中修改</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={refreshAdmin}>
            <RefreshCw size={15} />
            刷新
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => scanAll.mutate()}
            disabled={libraries.length === 0 || scanAll.isPending}
            title="一键扫描所有媒体库（依次排队执行）"
          >
            {scanAll.isPending ? <Loader2 size={15} className="animate-spin" /> : <ListChecks size={15} />}
            扫描全部
          </button>
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus size={16} />
            添加媒体库
          </button>
        </div>
      </div>

      {activeJobs.length > 0 ? (
        <div className="mb-4 space-y-3">
          {activeJobs.map((job) => (
            <ProgressCard key={job.id} job={job} />
          ))}
        </div>
      ) : null}

      {libs.isLoading ? (
        <PageLoader label="正在加载媒体库…" />
      ) : libs.isError ? (
        <ErrorState message={errorMessage(libs.error)} onRetry={() => void libs.refetch()} />
      ) : libraries.length === 0 ? (
        <EmptyState
          icon={<LibraryIcon size={32} />}
          title="还没有媒体库"
          description="在 docker-compose.yml 中把宿主机的音乐目录只读挂载到容器里（例如 ./music:/media/music:ro，并设置 MUSICX_MEDIA_DIR=/media/music），然后点击「添加媒体库」填写相同路径并启动扫描。"
          action={
            <button type="button" className="btn-primary" onClick={openCreate}>
              <Plus size={16} />
              添加媒体库
            </button>
          }
        />
      ) : (
        <div className="card divide-y divide-ink-800/80">
          {libraries.map((lib) => {
            const libScanning = lib.scanning || activeJobs.some((j) => j.library_id === lib.id)
            return (
              <LibraryRow
                key={lib.id}
                lib={lib}
                scanning={libScanning}
                saving={update.isPending && update.variables?.id === lib.id}
                ordinaryUsers={ordinaryUsers.length}
                grantedUsers={ordinaryUsers.filter((u) => (u.library_ids ?? []).includes(lib.id)).length}
                onSaveName={(nextName) => saveName(lib, nextName)}
                onSaveFrequency={(next) => saveFrequency(lib, next)}
                onSaveGrantAll={(next) => saveGrantAllUsers(lib, next)}
                onScan={() => startScan.mutate(lib.id)}
                onDelete={() => setDeleteTarget(lib)}
              />
            )
          })}
        </div>
      )}

      <section className="mt-10">
        <h3 className="mb-3 text-lg font-bold tracking-tight text-cream">扫描记录</h3>
        {recentJobs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-ink-700/80 px-5 py-8 text-center text-sm text-mute">还没有扫描记录。添加媒体库后点击「立即扫描」。</div>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-ink-800 text-[11px] uppercase tracking-wider text-mute">
                  <th className="px-4 py-3 font-medium">媒体库</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 text-right font-medium">总数</th>
                  <th className="px-3 py-3 text-right font-medium">新增</th>
                  <th className="px-3 py-3 text-right font-medium">更新</th>
                  <th className="px-3 py-3 text-right font-medium">跳过</th>
                  <th className="px-3 py-3 text-right font-medium">失效</th>
                  <th className="px-3 py-3 text-right font-medium">错误</th>
                  <th className="px-3 py-3 font-medium">时间</th>
                  <th className="px-4 py-3 text-right font-medium">详情</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-800/70">
                {recentJobs.map((job) => (
                  <tr key={job.id} className="text-sand">
                    <td className="max-w-[180px] truncate px-4 py-3 font-medium text-cream">{job.library_name || '—'}</td>
                    <td className="px-3 py-3">
                      <StatusChip status={job.status} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{job.total}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-emerald-300">{job.added}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-sky-300">{job.updated}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{job.skipped}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{job.missing}</td>
                    <td className={`px-3 py-3 text-right tabular-nums ${job.errors > 0 ? 'text-rose-300' : ''}`}>{job.errors}</td>
                    <td className="px-3 py-3 text-xs text-mute" title={formatDateTime(job.started_at || job.created_at)}>
                      {relativeTime(job.finished_at || job.started_at || job.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" className="text-xs font-medium text-amber-300 transition hover:text-amber-200" onClick={() => setDetailId(job.id)}>
                        查看
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create library */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="添加媒体库"
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)} disabled={create.isPending}>
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={create.isPending}
              onClick={() => {
                if (!rootPath.trim()) {
                  setFormError('请填写媒体目录路径')
                  return
                }
                if (!rootPath.trim().startsWith('/') && !/^[a-zA-Z]:[\\/]/.test(rootPath.trim())) {
                  setFormError('媒体目录必须是绝对路径（例如 /media/music）')
                  return
                }
                setFormError('')
                create.mutate()
              }}
            >
              {create.isPending ? <Spinner className="h-4 w-4" /> : <Plus size={15} />}
              添加
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="名称" hint="留空时使用目录的最后一段作为名称">
            <input className="input" value={name} maxLength={80} placeholder="例如：我的音乐" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="服务器上的目录路径" hint="必须是 MusicX 进程能看到且已存在的绝对路径。Docker 部署时对应 container 内的挂载点，例如 /media/music">
            <input className="input font-mono" value={rootPath} placeholder="/media/music" onChange={(e) => setRootPath(e.target.value)} />
          </Field>
          <Field label="自动扫描频率" hint="实时模式会监听目录变化并自动触发扫描；定时模式会按上次扫描时间自动补扫。">
            <select className="input" value={createFreq} onChange={(e) => setCreateFreq(e.target.value as ScanFrequency)}>
              {SCAN_FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-ink-700/70 bg-ink-900/50 px-3.5 py-3">
            <input type="checkbox" checked={grantAll} onChange={(e) => setGrantAll(e.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-500" />
            <span className="text-sm text-sand">
              <span className="block font-medium text-cream">授权给普通用户</span>
              <span className="mt-0.5 block text-xs text-mute">勾选后，所有普通用户（包括之后新建的普通用户）无需单独授权即可访问此媒体库；不勾选时仅管理员可用，可在「设置 → 用户管理」中按用户授权。</span>
            </span>
          </label>
          {formError ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
              <AlertTriangle size={15} className="mt-0.5 flex-none" />
              <span>{formError}</span>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Delete library */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除媒体库"
        message={
          <>
            确定要删除媒体库「<span className="font-semibold text-cream">{deleteTarget?.name}</span>」吗？这会从 MusicX 的数据库中移除该库的{' '}
            <span className="font-semibold text-cream">{deleteTarget?.track_count ?? 0}</span> 首歌曲记录、所属歌单条目和播放记录。宿主机上的原始音乐文件不会被删除。
          </>
        }
        confirmText="删除媒体库"
        danger
        loading={remove.isPending}
        onConfirm={() => {
          if (deleteTarget) remove.mutate(deleteTarget.id)
        }}
        onClose={() => setDeleteTarget(null)}
      />

      {/* Scan detail */}
      <Modal open={Boolean(detailId)} onClose={() => setDetailId(null)} title="扫描详情" size="lg">
        {detail.isLoading ? (
          <PageLoader label="正在加载扫描详情…" />
        ) : detail.isError ? (
          <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
        ) : detail.data ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip status={detail.data.job.status} />
              <span className="text-sm text-sand">{detail.data.job.library_name || '媒体库'}</span>
              <span className="text-xs text-mute">· 开始于 {formatDateTime(detail.data.job.started_at || detail.data.job.created_at)}</span>
            </div>
            {detail.data.job.message ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/5 px-3.5 py-2.5 text-sm text-rose-200">
                <XCircle size={15} className="mt-0.5 flex-none" />
                <span className="break-words">{detail.data.job.message}</span>
              </div>
            ) : null}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {[
                ['总数', detail.data.job.total],
                ['已处理', detail.data.job.processed],
                ['新增', detail.data.job.added],
                ['更新', detail.data.job.updated],
                ['跳过', detail.data.job.skipped],
                ['失效', detail.data.job.missing],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl bg-ink-900/60 px-2 py-2 text-center">
                  <div className="text-base font-bold tabular-nums text-cream">{value}</div>
                  <div className="text-[11px] text-mute">{label}</div>
                </div>
              ))}
            </div>
            <div>
              <h4 className="mb-2 text-sm font-semibold text-cream">
                错误与跳过项 <span className="font-normal text-mute">({detail.data.errors.length})</span>
              </h4>
              {detail.data.job.current_path ? (
                <p className="mb-3 break-all text-xs text-mute">
                  最后处理的文件：<span className="font-mono text-sand">{detail.data.job.current_path}</span>
                  {detail.data.job.started_at > 0 ? ` · 用时 ${formatTime((Math.max(detail.data.job.finished_at, Date.now()) - detail.data.job.started_at) / 1000)}` : ''}
                </p>
              ) : null}
              {detail.data.errors.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-3 text-sm text-emerald-200">
                  <CheckCircle2 size={16} />
                  本次扫描没有记录到错误
                </div>
              ) : (
                <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {detail.data.errors.map((e) => (
                    <li key={e.id} className="rounded-xl border border-ink-700/70 bg-ink-900/50 px-3.5 py-2.5">
                      <div className="break-all font-mono text-xs text-rose-200">{e.path}</div>
                      <div className="mt-1 break-words text-xs text-mute">{e.message}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
