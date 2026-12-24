import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, CheckCircle2, HardDrive, KeyRound, LayoutList, Library, Music2, Palette, PlayCircle, RefreshCw, RotateCcw, Save, UserRound } from 'lucide-react'
import { del, errorMessage, get, patch, post, put } from '../lib/api'
import { formatBytes } from '../lib/format'
import { THEMES } from '../lib/theme'
import { TRACK_DETAIL_FONT_SIZES, TRACK_DETAIL_LAYOUTS } from '../lib/detailLayout'
import { fileToAvatarDataUrl } from '../lib/avatar'
import type { HealthInfo, MeResponse, TranscodeCacheInfo, User } from '../lib/types'
import { useMe } from '../hooks/useAuth'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { ConfirmDialog, Field, PageLoader, Spinner } from '../components/ui'
import { UserAvatar } from '../components/UserAvatar'

const BITRATES: { value: number; label: string }[] = [
  { value: 0, label: '原始' },
  { value: 128, label: '128 kbps' },
  { value: 192, label: '192 kbps' },
  { value: 256, label: '256 kbps' },
  { value: 320, label: '320 kbps' },
]
const CACHE_SIZES = [1, 4, 8, 16]
const CACHE_RETAIN_DAYS = [7, 14, 21]

export function SettingsAccountPage() {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const theme = useUI((s) => s.theme)
  const setTheme = useUI((s) => s.setTheme)
  const trackDetailLayout = useUI((s) => s.trackDetailLayout)
  const setTrackDetailLayout = useUI((s) => s.setTrackDetailLayout)
  const trackDetailFontSize = useUI((s) => s.trackDetailFontSize)
  const setTrackDetailFontSize = useUI((s) => s.setTrackDetailFontSize)
  const { data, isLoading } = useMe()
  const bitrate = usePlayer((s) => s.bitrate)
  const sourceMode = usePlayer((s) => s.sourceMode)

  const [displayName, setDisplayName] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [clearCacheOpen, setClearCacheOpen] = useState(false)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => get<HealthInfo>('/health'),
    staleTime: 60_000,
    retry: false,
  })

  const cacheQuery = useQuery({
    queryKey: ['transcode-cache'],
    queryFn: () => get<TranscodeCacheInfo>('/settings/transcode-cache'),
    staleTime: 10_000,
    refetchInterval: 5_000,
  })

  const updateCache = useMutation({
    mutationFn: (payload: { max_gb?: number; retain_days?: number }) =>
      put<TranscodeCacheInfo>('/admin/settings/transcode-cache', payload),
    onSuccess: (res) => {
      qc.setQueryData(['transcode-cache'], res)
      toast('转码缓存设置已保存', 'success')
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const clearCache = useMutation({
    mutationFn: () => del<TranscodeCacheInfo>('/admin/settings/transcode-cache'),
    onSuccess: (res) => {
      qc.setQueryData(['transcode-cache'], res)
      setClearCacheOpen(false)
      toast('转码缓存已清空', 'success')
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const updateMeUser = (user: User) => {
    qc.setQueryData<MeResponse | null>(['me'], (old) => (old ? { ...old, user } : old))
  }

  const profile = useMutation({
    mutationFn: (name: string) => patch<{ user: User }>('/me', { display_name: name }),
    onSuccess: (res) => {
      updateMeUser(res.user)
      setDisplayName(null)
      toast('个人资料已更新', 'success')
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const avatar = useMutation({
    mutationFn: (dataUrl: string) => patch<{ user: User }>('/me', { avatar: dataUrl }),
    onSuccess: (res) => {
      updateMeUser(res.user)
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      toast(res.user.avatar ? '头像已更新' : '已恢复默认头像', 'success')
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const uploadAvatar = async (file: File) => {
    setAvatarUploading(true)
    try {
      const dataUrl = await fileToAvatarDataUrl(file)
      avatar.mutate(dataUrl)
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setAvatarUploading(false)
    }
  }

  const password = useMutation({
    mutationFn: () => post<void>('/me/password', { current_password: currentPassword, new_password: newPassword }),
    onSuccess: () => {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast('密码已更新，其他设备上的登录已失效', 'success')
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  if (isLoading) return <PageLoader />
  if (!data) return null
  const { user, libraries } = data
  const isAdmin = user.role === 'admin'
  const cache = cacheQuery.data
  const nameValue = displayName ?? user.display_name

  const saveProfile = (e: FormEvent) => {
    e.preventDefault()
    const v = nameValue.trim()
    if (!v) {
      toast('昵称不能为空', 'error')
      return
    }
    if (v.length > 40) {
      toast('昵称不能超过 40 个字符', 'error')
      return
    }
    profile.mutate(v)
  }

  const savePassword = (e: FormEvent) => {
    e.preventDefault()
    if (!currentPassword || !newPassword) {
      toast('请填写当前密码和新密码', 'error')
      return
    }
    if (newPassword.length < 8) {
      toast('新密码至少需要 8 位', 'error')
      return
    }
    if (newPassword !== confirmPassword) {
      toast('两次输入的新密码不一致', 'error')
      return
    }
    password.mutate()
  }

  return (
    <div className="space-y-6">
      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-cream">
          <UserRound size={18} className="text-amber-400" />
          个人资料
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-ink-700/70 bg-ink-900/50 p-4">
          <UserAvatar user={user} className="h-20 w-20" />
          <div className="min-w-[200px] flex-1">
            <div className="text-sm font-medium text-cream">用户头像</div>
            <p className="mt-0.5 text-xs leading-relaxed text-mute">支持 PNG、JPG、WebP，会自动裁剪为正方形并压缩；未设置时显示系统默认头像。</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.currentTarget.value = ''
                  if (file) void uploadAvatar(file)
                }}
              />
              <button
                type="button"
                className="btn-secondary !px-3 !py-1.5 text-xs"
                onClick={() => fileInputRef.current?.click()}
                disabled={avatarUploading || avatar.isPending}
              >
                {avatarUploading ? <Spinner className="h-3.5 w-3.5" /> : <Camera size={14} />}
                {avatarUploading ? '处理中…' : '上传头像'}
              </button>
              {user.avatar ? (
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 text-xs"
                  disabled={avatar.isPending || avatarUploading}
                  onClick={() => avatar.mutate('')}
                >
                  {avatar.isPending ? <Spinner className="h-3.5 w-3.5" /> : <RotateCcw size={14} />}
                  恢复默认头像
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <form onSubmit={saveProfile} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="用户名">
            <input className="input opacity-70" value={user.username} disabled />
          </Field>
          <Field label="角色">
            <input className="input opacity-70" value={user.role === 'admin' ? '管理员' : '普通用户'} disabled />
          </Field>
          <div className="sm:col-span-2">
            <Field label="昵称" hint="显示在侧边栏和顶部，长度 1-40 个字符">
              <div className="flex gap-2">
                <input className="input" value={nameValue} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} />
                <button type="submit" className="btn-primary flex-none" disabled={profile.isPending || nameValue.trim() === user.display_name}>
                  {profile.isPending ? <Spinner className="h-4 w-4" /> : <Save size={15} />}
                  保存
                </button>
              </div>
            </Field>
          </div>
        </form>
      </section>

      <section id="theme" className="card scroll-mt-24 p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-cream">
          <Palette size={18} className="text-amber-400" />
          外观主题
        </h2>
        <p className="mt-1 text-xs text-mute">只保留深色与浅色两种外观，切换立即生效并保存在当前浏览器中。</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {THEMES.map((t) => {
            const active = theme === t.id
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => setTheme(t.id)}
                className={`group rounded-2xl border p-3 text-left transition ${
                  active
                    ? 'border-amber-500/70 bg-amber-500/[0.06] shadow-glow'
                    : 'border-ink-700 bg-ink-900/50 hover:border-ink-500 hover:bg-ink-800/60'
                }`}
              >
                <div
                  className="relative overflow-hidden rounded-xl p-3"
                  style={{ background: t.preview.bg, border: `1px solid ${t.preview.surface}` }}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-xl"
                      style={{ background: `linear-gradient(135deg, ${t.preview.accent}, ${t.preview.accent2})` }}
                    >
                      <Music2 size={14} color="#ffffff" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="h-1.5 w-3/4 rounded-full" style={{ background: t.preview.text, opacity: 0.88 }} />
                      <div className="h-1.5 w-1/2 rounded-full" style={{ background: t.preview.text, opacity: 0.35 }} />
                    </div>
                  </div>
                  <div className="mt-3 rounded-lg p-2" style={{ background: t.preview.surface }}>
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: t.preview.accent }} />
                      <span className="h-1.5 w-12 rounded-full" style={{ background: t.preview.text, opacity: 0.55 }} />
                      <span className="ml-auto h-1.5 w-6 rounded-full" style={{ background: t.preview.accent, opacity: 0.9 }} />
                    </div>
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full" style={{ background: t.preview.bg }}>
                      <div
                        className="h-full w-2/3 rounded-full"
                        style={{ background: `linear-gradient(90deg, ${t.preview.accent}, ${t.preview.accent2})` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-cream">{t.name}</div>
                    <div className="mt-0.5 text-[11px] text-mute">{t.description}</div>
                  </div>
                  <span
                    className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full transition ${
                      active
                        ? 'bg-amber-500 text-on-accent'
                        : 'border border-ink-600 text-transparent group-hover:border-ink-500'
                    }`}
                  >
                    <CheckCircle2 size={13} />
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-cream">
          <LayoutList size={18} className="text-amber-400" />
          歌曲详情排版
        </h2>
        <p className="mt-1 text-xs text-mute">调整歌曲详情页的歌词与歌曲信息布局以及歌词字号，设置立即生效并保存在当前浏览器中。</p>
        <div className="mt-4 space-y-5">
          <div>
            <div className="label">页面布局</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {TRACK_DETAIL_LAYOUTS.map((option) => {
                const active = trackDetailLayout === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) {
                        setTrackDetailLayout(option.value)
                        toast(`歌曲详情排版已切换为「${option.label}」`, 'success')
                      }
                    }}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/15'
                        : 'border-ink-700 bg-ink-900/60 hover:border-ink-500 hover:bg-ink-800/60'
                    }`}
                  >
                    <div className={`text-sm font-medium ${active ? 'text-amber-200' : 'text-cream'}`}>{option.label}</div>
                    <div className="mt-1 text-[11px] leading-relaxed text-mute">{option.description}</div>
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <div className="label">歌词字号</div>
            <div className="flex flex-wrap gap-2">
              {TRACK_DETAIL_FONT_SIZES.map((option) => {
                const active = trackDetailFontSize === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) {
                        setTrackDetailFontSize(option.value)
                        toast(`歌词字号已调整为「${option.label}」`, 'success')
                      }
                    }}
                    className={`rounded-xl border px-4 py-2 text-sm font-medium transition ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                        : 'border-ink-700 bg-ink-900/60 text-sand hover:border-ink-500 hover:text-cream'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-cream">
          <KeyRound size={18} className="text-amber-400" />
          修改密码
        </h2>
        <p className="mt-1 text-xs text-mute">修改成功后，除当前设备外的其他登录会话都会被注销。</p>
        <form onSubmit={savePassword} className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="当前密码">
            <input className="input" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </Field>
          <Field label="新密码">
            <input className="input" type="password" autoComplete="new-password" placeholder="至少 8 位" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </Field>
          <Field label="确认新密码">
            <input className="input" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </Field>
          <div className="sm:col-span-3">
            <button type="submit" className="btn-primary" disabled={password.isPending}>
              {password.isPending ? <Spinner className="h-4 w-4" /> : <CheckCircle2 size={15} />}
              更新密码
            </button>
          </div>
        </form>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-cream">
          <PlayCircle size={18} className="text-amber-400" />
          播放与转码
        </h2>
        <div className="mt-4 space-y-5">
          <div>
            <div className="label">转码码率</div>
            <div className="flex flex-wrap gap-2">
              {BITRATES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    usePlayer.getState().setBitrate(option.value)
                    toast(option.value === 0 ? '转码码率已设为原始码率' : `转码码率已设为 ${option.value} kbps`, 'success')
                  }}
                  className={`rounded-xl border px-4 py-2 text-sm font-medium transition ${
                    bitrate === option.value
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                      : 'border-ink-700 bg-ink-900/60 text-sand hover:border-ink-500 hover:text-cream'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-mute">
              浏览器可直接播放的格式（MP3、FLAC、AAC、M4A、OGG、WAV 等）会直接流式传输，不消耗服务器转码资源。APE、DSD、WMA、DTS
              等浏览器不支持的格式会由服务器用 FFmpeg 实时转成 MP3。默认使用「原始码率」，即按源文件自身码率转码（最高 320 kbps）；也可以手动选择固定码率，码率越高音质越好、占用带宽越多。正在转码播放时切换码率会从当前位置重新开始。
            </p>
            <p className="mt-1.5 text-xs text-mute">
              当前播放来源：
              {sourceMode === 'transcode'
                ? `服务器转码（${bitrate === 0 ? '原始码率' : `${bitrate} kbps`}）`
                : sourceMode === 'native'
                  ? '直接播放'
                  : '未在播放'}
            </p>
          </div>

          <div className="border-t border-ink-700/60 pt-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-sm font-medium text-cream">
                  <HardDrive size={15} className="text-amber-400" />
                  转码缓存
                </div>
                <p className="mt-0.5 text-xs text-mute">仅对浏览器无法直接播放的格式（APE、WMA、DSF 等）生效：完成转码后写入服务器磁盘，再次播放同一首歌时直接命中缓存。MP3、FLAC、M4A 等原生格式直接播放，不占用缓存。本页每 5 秒自动刷新用量。</p>
              </div>
              <button
                type="button"
                className="icon-btn h-8 w-8"
                title="刷新缓存状态"
                aria-label="刷新缓存状态"
                onClick={() => void cacheQuery.refetch()}
                disabled={cacheQuery.isFetching}
              >
                <RefreshCw size={14} className={cacheQuery.isFetching ? 'animate-spin' : ''} />
              </button>
            </div>

            {cacheQuery.isLoading ? (
              <p className="mt-3 text-xs text-mute">正在读取缓存状态…</p>
            ) : cacheQuery.isError ? (
              <p className="mt-3 text-xs text-rose-300">{errorMessage(cacheQuery.error)}</p>
            ) : cache ? (
              <div className="mt-3 space-y-3">
                <div className="rounded-xl border border-ink-700/70 bg-ink-900/50 p-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-cream">
                      {formatBytes(cache.size_bytes)}
                      <span className="ml-1 text-xs font-normal text-mute">/ {cache.max_gb} GB</span>
                    </span>
                    <span className="text-xs text-mute">{cache.file_count} 个缓存文件</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-700">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500"
                      style={{
                        width: `${cache.max_bytes > 0 ? Math.min(100, (cache.size_bytes / cache.max_bytes) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-mute">
                    <span>自动清理周期：{cache.retain_days} 天（超过周期的旧缓存会被清理）</span>
                    {isAdmin && cache.file_count > 0 ? (
                      <button
                        type="button"
                        className="text-rose-300 transition hover:text-rose-200 disabled:opacity-50"
                        onClick={() => setClearCacheOpen(true)}
                        disabled={clearCache.isPending}
                      >
                        {clearCache.isPending ? '清理中…' : '立即清空缓存'}
                      </button>
                    ) : null}
                  </div>
                  {cache.file_count === 0 ? (
                    <p className="mt-2 text-[11px] leading-relaxed text-mute/90">
                      暂无缓存文件。完整播放一次需要转码的歌曲后会自动生成；中途切换歌曲或拖动进度会重新发起转码。
                    </p>
                  ) : null}
                </div>

                {isAdmin ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <div className="label">缓存上限</div>
                        <div className="flex flex-wrap gap-2">
                          {CACHE_SIZES.map((gb) => {
                            const active = cache.max_gb === gb
                            return (
                              <button
                                key={gb}
                                type="button"
                                disabled={updateCache.isPending}
                                onClick={() => {
                                  if (!active) updateCache.mutate({ max_gb: gb })
                                }}
                                className={`rounded-xl border px-3.5 py-2 text-sm font-medium transition disabled:opacity-50 ${
                                  active
                                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                                    : 'border-ink-700 bg-ink-900/60 text-sand hover:border-ink-500 hover:text-cream'
                                }`}
                              >
                                {gb} GB
                              </button>
                            )
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="label">自动清理周期</div>
                        <div className="flex flex-wrap gap-2">
                          {CACHE_RETAIN_DAYS.map((days) => {
                            const active = cache.retain_days === days
                            return (
                              <button
                                key={days}
                                type="button"
                                disabled={updateCache.isPending}
                                onClick={() => {
                                  if (!active) updateCache.mutate({ retain_days: days })
                                }}
                                className={`rounded-xl border px-3.5 py-2 text-sm font-medium transition disabled:opacity-50 ${
                                  active
                                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                                    : 'border-ink-700 bg-ink-900/60 text-sand hover:border-ink-500 hover:text-cream'
                                }`}
                              >
                                {days} 天
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                    <p className="text-[11px] leading-relaxed text-mute/80">
                      调低缓存上限后会立即按最近最少使用顺序清理超出部分；超过清理周期的缓存文件会在后台自动删除。清空缓存不会影响正在播放的音频。
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-mute">缓存上限与自动清理周期由管理员统一设置。</p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-cream">
          <Library size={18} className="text-amber-400" />
          我可访问的媒体库
        </h2>
        {libraries.length === 0 ? (
          <p className="mt-3 text-sm text-mute">
            {user.role === 'admin' ? (
              <>
                还没有任何媒体库。请前往{' '}
                <Link to="/settings/libraries" className="font-medium text-amber-300 transition hover:text-amber-200">
                  设置 → 媒体库与扫描
                </Link>{' '}
                添加。
              </>
            ) : (
              '尚未被分配任何媒体库，请联系管理员授权。'
            )}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-ink-800">
            {libraries.map((lib) => (
              <li key={lib.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate font-medium text-cream">{lib.name}</span>
                <span className="flex-none text-xs text-mute">
                  {lib.track_count} 首{lib.scanning ? ' · 扫描中' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="pb-4 text-center text-xs text-mute/70">
        MusicX {health.data?.version ? `v${health.data.version}` : ''} · 自托管音乐服务
      </div>

      <ConfirmDialog
        open={clearCacheOpen}
        title="清空转码缓存"
        message={<>确定要清空服务器上的全部转码缓存吗？缓存文件会被删除，之后播放需要重新转码，正在播放的音频不受影响。</>}
        confirmText="清空缓存"
        danger
        loading={clearCache.isPending}
        onConfirm={() => clearCache.mutate()}
        onClose={() => setClearCacheOpen(false)}
      />
    </div>
  )
}
