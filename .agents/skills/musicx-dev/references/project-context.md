# MusicX 核心项目上下文

## 项目概览

- 仓库：当前仓库根目录（跨平台，日常开发在 `dev` 分支提交；`main` 为稳定/发布基线）。
- 架构：Go 后端（`backend/`）+ React/TypeScript/Vite/Tailwind 前端（`web/`）+ SQLite（WAL、单写连接 + 读连接池、FTS5）+ 单容器 Docker（FFmpeg + 前端静态文件）。
- 线上环境：主机、应用地址、部署目录、数据库路径等均由技能根目录的 `local.env`（`MX_*` 环境变量）提供；本文档不记录具体内网地址、目录或账号。
- 线上媒体库：名称、ID、曲目数等可能随环境变化，运行时通过管理 API（`GET /admin/libraries`）查询；不要假设固定库名/ID。线上可能有用户自行创建的账号/歌单，默认不要修改或清理非自己创建的测试数据。
- 连接信息/密码等放在本技能根目录的 `local.env`（已被 `.gitignore` 忽略，绝不提交）；模板见 `local.env.example`。

## 不可违反的约束

1. 只能只读扫描本地音乐目录，绝不修改/删除用户音乐文件。
2. 所有列表、搜索、专辑/歌手、封面、歌词、播放/转码流、进度、收藏、历史、歌单操作都必须按调用者可见范围鉴权；越权或不存在的资源统一返回 `404 not_found`。
3. 多用户隔离：`admin` / `user`；歌单严格属于创建者（管理员也看不到他人歌单）；收藏、历史、进度、会话、队列快照按账号隔离。
4. 播放：浏览器原生格式（MP3/FLAC/M4A/OGG/WAV）直接 HTTP Range/206；不支持的格式（APE/WMA/DSF/DTS 等）通过 FFmpeg 实时转码 MP3/AAC；`bitrate=original` 跟随源码率；只有转码格式才会占用 `<DataDir>/transcode-cache/`。
5. 每次迭代结束：后端全量测试通过、前端构建通过、在 `dev` 上提交（`main` 仅用于稳定/发布，除非明确要求不直接提交）、工作区干净，最终回复使用中文。
6. 不提交 `.env`、`local.env`、`runtime/`、`web/dist`、DB、日志和任何真实凭据。

## 已实现功能（主要功能清单，随迭代更新）

- 音乐库：只读扫描、增量扫描（大小 + mtime）、FFmpeg 元数据/封面/内嵌歌词、`.lrc` sidecar、自动扫描频率（off/realtime/30m/6h/12h/24h）、扫描全部、扫描错误记录、自动清理孤立专辑/歌手。
- 元数据乱码修复：`backend/internal/media/textencoding.go`，`probeVersion = 5`；修复 GBK/GB18030/Big5、被误读为 Latin-1 的 UTF-8、混合歌词中的 UTF-8 片段；保留 `Café`、`Björk` 和合法 NBSP；`.lrc` 非 UTF-8 用 GBK/Big5 解码；升级 probeVersion 会自动重扫未变化文件。
- 用户/权限：Argon2id、HttpOnly SameSite=Lax Cookie session（DB 存 token SHA-256）、CSRF `X-Requested-With: MusicX`、登录限流、禁用/降级清会话、禁止移除最后一个管理员、头像 data URL。
- 媒体库授权（最新模型，迁移 `005_library_grant_all_users.sql`）：
  - `libraries.grant_all_users = 1` 表示**所有普通用户（包括之后新建的普通用户）无需单独授权即可访问**。
  - `grant_all_users = 0` 时普通用户仅能通过 `library_users` 显式授权访问。
  - `GET /admin/libraries`、创建/更新响应含 `grant_all_users`；创建/更新 `PATCH /admin/libraries/{id}` 用 `grant_all_users: true|false` 切换。
  - 用户管理页前端把公开媒体库计算为普通用户有效权限，`/admin/users` 返回的 `library_ids` 仍只包含显式授权。
- 播放与队列：
  - `web/src/stores/player.ts`：按账号本地快照 `musicx:player-state:v1:<userId>`，保存 queue、originalQueue、index、shuffle、repeat、currentTime、lazyTotal、lazyRandom/lazyList；刷新/重新登录后恢复当前歌曲与队列（暂停状态，不自动播放）。
  - `Layout.tsx` 在登录后调用 `hydrateForUser(user.id)`；退出登录和 401 时调用 `suspend()`（保存快照、停止引擎、保留本地快照）；`clearQueue` 会清除快照；`seek` 支持未加载的恢复状态；快照更新做了节流 + `pagehide`/`visibilitychange` 刷新；localStorage 配额超限时回退保存当前项附近的有界队列。
  - 沉浸播放页：点击底部栏歌曲海报进入；3 秒自动隐藏指针/控件，移动鼠标立即恢复；可收藏、添加到歌单、加入队列、歌曲详情；全局 `Modal` z-index 为 `z-[95]`（沉浸页 `z-[90]`）。
  - 播放队列面板：悬浮「定位当前播放」按钮平滑滚动到当前歌曲；懒加载队列保留。
  - 添加到歌单选择框：`GET /playlists?track_id=...` 返回 `has_track`，已存在显示「已添加」；添加动作不更新 `playlists.updated_at`，因此歌单顺序不变化。
  - 上次播放进度/历史：服务器有 progress/played API；本地快照也会恢复播放位置。
- 主题：只有「深色」（zinc 背景 + 蓝/靛强调）与「浅色」（白卡片 + 浅灰背景 + 蓝/靛强调）；旧值 `warm/ocean/forest/dusk` 在 `theme.ts` 与 `index.html` 预加载脚本中迁移为 `dark`；localStorage key `musicx:theme`。
- 其他：听歌排行（全时段播放次数倒序）、统一设置页、头像（个人设置 + 管理员新建/编辑用户）、转码缓存设置/清空/每 5 秒刷新、备份（VACUUM INTO）、README 截图 `docs/screenshots/`。
- UI 悬停：`index.css` 有 `--c-row-hover` 主题 token（深色 31 31 36 / 浅色 226 232 240），列表行用 `hover:bg-row-hover`，标题 hover 变蓝。

## 数据库迁移（按文件名排序执行）

- `001_init.sql` 初始表（users/sessions/libraries/library_users/artists/albums/tracks/track_artists/tracks_fts/favorites/playlists/playlist_tracks/play_history/playback_positions/scan_jobs/scan_errors）
- `002_probe_version.sql`、`002_settings.sql`
- `003_library_scan_frequency.sql`
- `004_user_avatar.sql`（users.avatar）
- `005_library_grant_all_users.sql`（libraries.grant_all_users，默认 0）
- 文档：`docs/database.md` 需要随迁移更新。

## 关键代码文件

- 后端：
  - `backend/internal/media/{probe.go,scanner.go,textencoding.go,textencoding_test.go,transcode_cache.go,covers.go,scheduler.go}`
  - `backend/internal/store/{libraries.go,library.go,users.go,playlists.go,scans.go,models.go,db.go,migrations/}`
  - `backend/internal/server/{server.go,admin.go,auth.go,library.go,playlists.go,stream.go,transcode_cache.go,e2e_test.go,auth_test.go,testutil_test.go}`
- 前端：
  - `web/src/stores/{player.ts,ui.ts}`
  - `web/src/components/{Layout.tsx,PlayerBar.tsx,ImmersivePlayer.tsx,QueuePanel.tsx,PlaylistPicker.tsx,TrackTable.tsx,SeekBar.tsx,UserAvatar.tsx,ui.tsx}`
  - `web/src/pages/admin/{AdminLibrariesPage.tsx,AdminUsersPage.tsx,AdminBackupsPage.tsx}`
  - `web/src/pages/{SettingsAccountPage.tsx,HomePage.tsx,HistoryPage.tsx,RankingsPage.tsx,...}`
  - `web/src/lib/{theme.ts,types.ts,api.ts,avatar.ts,queue.ts,format.ts}`
  - `web/src/index.css` 主题 token；`web/index.html` 预绘制主题迁移；`web/tailwind.config.js`
- 文档：`README.md`、`docs/database.md`、`docs/screenshots/`（旧暖色截图已在 1514449 后替换为新深色主题截图；新增 UI 变更可重拍）。
- 版本：服务端（Go 后端 + Web 共用）以根目录 `VERSION` 为准，发布标签 `vX.Y.Z`；Android 独立使用 `android/gradle.properties` 的 `musicx.versionName` / `musicx.versionCode`，发布标签 `android-vX.Y.Z`，两条发布线互不触发。

## 提交历史

- `33315d6` 初始化项目
- `968b894` 歌曲详情/沉浸播放/列表交互
- `56e8158` 随机播放/无限滚动/原始码率/转码缓存/主题精简
- `be3bd3b` 自动/批量扫描/卡片/队列滚动/详情排版/备份/歌单角标
- `66f1ea0` 听歌排行/用户头像/统一设置页/媒体库列表/README 截图
- `1514449` 修复旧式标签编码乱码，重做浅色/深色主题并验证转码缓存
- `9c44af8` 沉浸播放鼠标指针恢复 + 浅色主题列表悬浮反馈
- `9b5ae09` 媒体库普通用户授权/沉浸播放加歌单/用户头像/队列定位
- `f7161b4` 持久化播放队列 + 媒体库普通用户公开授权逻辑调整
- 后续功能与修复（Android 客户端、测试发布等）见 `git log` 与 `docs/android.md`。

## 已知细节/坑

- `go test` 需要设置 `GOTOOLCHAIN=local`、`GOPROXY=https://goproxy.cn,direct`、`GOSUMDB=sum.golang.google.cn`，以及 `MUSICX_TEST_FFMPEG`/`MUSICX_TEST_FFPROBE` 指向可用 FFmpeg。
- Windows PowerShell 直接 `python -c` 带引号/反斜杠容易失败且中文易乱码：优先写临时 `.py` 文件；需要正确显示中文时设置 `$env:PYTHONIOENCODING='utf-8'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8`。
- Git 有 CRLF 警告正常；不要提交 `web/dist`、DB、日志、`.agents/skills/*/local.env`、`runtime/`。
- 线上真实用户/歌单可能随时变化：验证脚本创建临时用户/歌单后必须清理；不要删除非自己创建的账号或改真实歌单。
- 线上应用 admin 密码未知/与 SSH 不同：通过 `open_live_session.py` 往 DB 插入临时 admin session（UA `readme-shots`，1h TTL）再调用 API；结束后用 `close_live_session.py` 删除并清理 `runtime/live_token.txt`。
- 旧数据中的 NBSP 等合法字符可能被 `latin1` 检测误报；检查 suspicious 时要区分。
- 浏览器截图/验证使用无头 Chrome + CDP（`--remote-debugging-port`），不能用 Playwright（环境未安装）。复用 skill 的 JS 脚本模式。
