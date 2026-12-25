# <img src="web/public/favicon.svg" width="36" height="36" alt="MusicX 图标"> MusicX

自托管音乐管理服务：Go 后端只读扫描本地音乐目录，React Web 客户端在线播放，支持多用户隔离、歌单、收藏、播放历史与断点续播。单容器部署（Go 二进制 + FFmpeg + 前端静态文件），数据库优先使用 SQLite。

## 功能特性

- **音乐库管理**：挂载一个或多个音乐目录（只读），增量扫描（按文件大小 + 修改时间跳过未变化的文件），自动提取标签、时长、码率、采样率、位深、内嵌封面、内嵌歌词；兼容修复旧式 GBK / GB18030 / Big5 编码标签以及被误读为 Latin-1 的 UTF-8 标签，避免歌曲名、歌手、专辑显示乱码；扫描错误按文件记录，在「设置 → 媒体库与扫描」查看。每个媒体库可设置自动扫描频率（不启用 / 实时 / 30 分钟 / 6 小时 / 12 小时 / 24 小时），列表行内可直接修改名称、是否授权给普通用户与扫描频率，支持一键「扫描全部」按队列依次扫描所有媒体库。
- **在线播放**：
  - 浏览器原生支持的格式（MP3 / FLAC / AAC(M4A) / OGG / WAV）直接以 HTTP Range（206）流式播放，支持拖动进度条。
  - 浏览器不支持的格式（WMA / APE / DSD / DTS 等）通过 FFmpeg 实时转码为 MP3 或 AAC（ADTS）流式输出，支持 `start` 秒偏移实现转码流定位。
  - 前端在原生播放失败时自动降级为转码播放一次。
  - 完成的转码结果会缓存到 `<DataDir>/transcode-cache/`，再次播放同一首歌直接命中缓存并支持 Range/206；缓存上限与自动清理周期可在「设置」中配置。MP3、FLAC、M4A 等浏览器原生格式直接播放，不占用转码缓存。
- **浏览与检索**：首页统计、最近添加、继续收听（支持左右滑动按钮查看）、专辑 / 歌手 / 歌曲列表与详情、FTS5 全文搜索（短词与中文自动回退 `LIKE`）、歌词（内嵌或同名 `.lrc`）。
- **个人空间**：歌单（增删改、排序、封面可手动选择歌单内歌曲海报或上传自定义图片，也可恢复自动封面或使用占位图）、收藏、最近播放（按歌曲去重，最多展示最近 100 首）、听歌排行（按当前账号全部时间内的播放次数从高到低排序，清空最近播放记录不影响排行）、断点续播进度（内存缓冲 + 定时落盘）。添加到歌单时会标记已存在的歌曲且不会打乱歌单顺序。
- **播放交互**：沉浸播放页支持收藏、添加到歌单、加入队列与查看歌曲详情，播放队列提供悬浮按钮一键定位到当前播放歌曲。上次播放的歌曲与播放队列按账号保存在浏览器本地，页面刷新或重新登录后会自动恢复并保持暂停状态。
- **用户头像与统一设置**：侧边栏左下角进入统一的「设置」页面，集中管理个人资料（可上传 PNG/JPG/WebP 头像并自动裁剪压缩为正方形，未设置时显示系统默认头像）、外观与播放偏好，以及管理员的媒体库扫描、用户管理和数据备份；管理员新建或编辑用户时也可为其设置头像。用户管理支持删除用户（二次确认，当前登录账号不可删除），删除时会一并清理该用户的歌单、收藏、播放记录、进度、听歌排行与登录会话。
- **浅色 / 深色主题**：提供「深色」（中性深灰背景 + 蓝色强调色）与「浅色」（白色卡片 + 浅灰背景 + 蓝色强调色）两套常规主题，切换立即生效并保存在当前浏览器中。
- **多用户与权限隔离**：
  - 角色：`admin` / `user`；管理员可管理音乐库、触发扫描、管理用户与授权、创建备份。
  - 每个音乐库可设置「授权给普通用户」（所有普通用户无需逐个授权即可访问，包括之后新建的用户），也可按用户显式授权；所有列表、搜索、专辑/歌手、封面、歌词、播放、转码、进度、收藏、历史接口都按调用者可见范围过滤，越权访问统一返回 `404 not_found`。
  - 歌单严格属于创建者（管理员也看不到他人的歌单）。
  - 转码并发限制：全局限流 + 每用户限流，排队超过 5 秒返回 `429 transcode_busy`。
- **安全**：Argon2id 密码哈希；会话使用 HttpOnly / SameSite=Lax Cookie，数据库仅保存令牌 SHA-256；所有非 GET API 必须携带 `X-Requested-With: MusicX`（CSRF 防护）；登录失败限流（同一 IP + 用户名 10 分钟内 8 次失败后限制 5 分钟）；禁用用户或降级管理员立即清除其全部会话；禁止移除最后一个管理员。
- **默认注册策略**：关闭开放注册，由管理员创建用户；首次启动可通过 Web 引导页创建管理员，或设置 `MUSICX_ADMIN_PASSWORD` 自动创建。
- **备份**：在「设置 → 数据备份」一键 `VACUUM INTO` 生成一致性 SQLite 备份到 `<DataDir>/backups/`。

## 界面截图

| | |
| --- | --- |
| **首页**：继续收听支持左右滑动按钮查看 | **听歌排行**：按全部时间内播放次数从高到低排序 |
| ![首页](docs/screenshots/home.png) | ![听歌排行](docs/screenshots/rankings.png) |
| **歌手**：悬浮时完整显示播放按钮 | **设置**：统一入口，含个人资料、头像与播放偏好 |
| ![歌手](docs/screenshots/artists.png) | ![设置](docs/screenshots/settings.png) |
| **媒体库与扫描**：列表行内直接修改名称、普通用户授权与自动扫描频率 | **用户管理**：成员授权与默认/自定义头像 |
| ![媒体库与扫描](docs/screenshots/libraries.png) | ![用户管理](docs/screenshots/users.png) |

## 技术栈

| 层 | 选型 |
| --- | --- |
| 后端 | Go 1.26、chi v5、`modernc.org/sqlite`（纯 Go，无需 CGO）、Argon2id、`singleflight` |
| 数据库 | SQLite（WAL、单写连接 + 读连接池、STRICT 表、UTC 毫秒时间戳），结构上便于后续替换为 PostgreSQL |
| 前端 | React 19、TypeScript、Vite 6、Tailwind CSS 3.4、TanStack Query v5、Zustand v5、React Router v7 |
| 媒体处理 | FFmpeg / ffprobe（探测元数据、抽取封面、实时转码） |
| 部署 | Docker 多阶段构建，单运行容器（Alpine + FFmpeg），音量 `/media` 只读、`/data` 持久化 |

## 目录结构

```
.
├── backend/                 # Go 后端
│   ├── cmd/musicx/          # 程序入口
│   └── internal/
│       ├── auth/            # Argon2id 密码哈希与校验
│       ├── config/          # 环境变量配置
│       ├── media/           # 扫描器、ffprobe 解析、封面缓存、转码限流
│       ├── server/          # HTTP 路由、鉴权、业务接口与集成测试
│       └── store/           # SQLite 访问层与迁移
├── web/                     # React 前端（Vite）
│   └── src/{components,hooks,lib,pages,stores}
├── android/                 # 原生 Android 客户端（Kotlin + Compose + Media3）
├── docs/android.md          # Android 客户端说明、构建、发布与测试
├── docs/database.md         # 数据库表与字段说明（数据字典）
├── docs/screenshots/        # README 界面截图
├── .github/workflows/       # Docker 发布与 Android CI 工作流
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

## Docker 镜像

官方镜像发布在 Docker Hub：[malcolmli/musicx](https://hub.docker.com/r/malcolmli/musicx)。

| 标签 | 说明 |
| --- | --- |
| `latest` | 最新发布版本，与同一次标签构建的 `vX.Y.Z` 指向同一镜像 |
| `vX.Y.Z` | 推送 `vX.Y.Z` 标签时构建的版本镜像，与服务端 `VERSION` 一致 |

生产环境建议固定到 `vX.Y.Z` 标签，升级时显式修改版本号，便于回滚。

- **架构**：`linux/amd64`、`linux/arm64`（x86 服务器与 arm64 NAS / 树莓派均可直接拉取）。
- **自包含**：镜像内已包含 Go 二进制、前端静态文件与 FFmpeg（`ffmpeg` / `ffprobe`），无需额外安装依赖。
- **运行用户**：镜像内为非 root 的 `musicx`（UID/GID `100:101`）；`docker-compose.yml` 默认以 `1000:1001` 运行，可用 `MUSICX_UID` / `MUSICX_GID` 覆盖为数据/音乐目录的属主。
- **端口与挂载**：服务监听容器内 `8080`；`/media` 为音乐目录（只读挂载），`/data` 存放 `music.db`、封面缓存、转码缓存与备份，需要持久化。
- **健康检查**：内置 `HEALTHCHECK`，轮询 `GET /api/v1/health`。
- 镜像由 GitHub Actions（[docker-publish.yml](.github/workflows/docker-publish.yml)）在推送 `vX.Y.Z` 标签时自动构建并推送到 Docker Hub。

```bash
docker pull malcolmli/musicx:latest
```

升级到新版本前建议先在「设置 → 数据备份」创建一次备份，然后：

```bash
docker compose pull        # 或 docker pull malcolmli/musicx:latest
docker compose up -d
```

## 快速开始（Docker Compose）

1. 准备目录：

   ```bash
   cp .env.example .env
   # 编辑 .env：把 MUSICX_MEDIA_PATH 指向你的音乐目录，例如 /mnt/music
   ```

2. 启动（二选一）：

   ```bash
   # 方式一：直接使用 Docker Hub 上的已发布镜像
   docker compose pull && docker compose up -d

   # 方式二：本地从源码构建镜像
   docker compose up -d --build
   ```

   > `docker-compose.yml` 的 `image` 默认指向 `malcolmli/musicx:latest`，可用环境变量 `MUSICX_IMAGE` 覆盖；带 `build` 段时 `docker compose up -d --build` 会用本地构建结果覆盖同名镜像。

3. 打开 `http://<主机>:8008`（默认端口映射为 `8008:8080`，可在 `.env` 中通过 `MUSICX_PORT` 修改）：
   - 如果设置了 `MUSICX_ADMIN_PASSWORD`（至少 8 位），首次启动会自动创建管理员 `MUSICX_ADMIN_USER`（默认 `admin`），直接登录即可。
   - 未设置时，页面会进入首次初始化引导页，填写管理员用户名和密码完成创建。

4. 默认会将 `/media` 注册为「默认音乐库」，`MUSICX_AUTO_SCAN=true` 时启动后自动扫描一次。也可以在「设置 → 媒体库与扫描」中新建多个音乐库、单独触发扫描、查看扫描错误。

> `docker-compose.yml` 默认以非 root 用户 `1000:1001` 运行（镜像内的 `musicx` 用户为 `100:101`，可用 `.env` 的 `MUSICX_UID` / `MUSICX_GID` 覆盖）。宿主机上的 `data` 目录**必须对该 UID/GID 可写**：bind mount 首次创建的空目录属于 `root:root`，直接启动会因 `music.db` 无法创建而反复报 `open sqlite: unable to open database file (14)`。启动前执行 `mkdir -p data && sudo chown -R 1000:1001 data`（换成你的实际 UID/GID，可用 `id -u` / `id -g` 查询）；若目录在 NFS 等 root_squash 存储上，改用命名卷挂载 `/data` 更稳妥。媒体目录以只读方式挂载（`:ro`），MusicX 不会修改你的音乐文件。

> 构建镜像时如需国内镜像加速，可在 `.env` 中设置 `GOPROXY=https://goproxy.cn,direct` 和 `NPM_REGISTRY=https://registry.npmmirror.com/`（compose 会作为 build args 传入 Dockerfile）。

### 不使用 Compose

直接运行 Docker Hub 上的已发布镜像（也可把 `malcolmli/musicx:latest` 换成 `vX.Y.Z` 固定版本）：

```bash
docker run -d --name musicx -p 8008:8080 \
  -v /path/to/music:/media:ro \
  -v /path/to/data:/data \
  -e TZ=Asia/Shanghai \
  -e MUSICX_ADMIN_PASSWORD=change-me-please \
  --restart unless-stopped \
  malcolmli/musicx:latest
```

音乐目录只对特定用户可读时，加上 `--user 1000:1001`（UID/GID 换成该目录属主）；不加 `--user` 时以镜像内的 `musicx`（`100:101`）运行，需保证 `/data` 对应目录对该 UID/GID 可写，否则会出现 `open sqlite: unable to open database file (14)`。如需本地构建，替换为 `docker build -t malcolmli/musicx:latest .` 再执行同样的 `docker run`。

## 本地开发与运行

前置：Go 1.26+、Node.js 20+、FFmpeg（`ffmpeg` 和 `ffprobe` 在 `PATH` 中，或通过 `MUSICX_FFMPEG` / `MUSICX_FFPROBE` 指定）。

### 后端

```bash
cd backend
go build -o musicx ./cmd/musicx

# 最小运行示例（在仓库根目录执行）
MUSICX_DATA_DIR=./data \
MUSICX_MEDIA_DIR=./media \
MUSICX_WEB_DIR=./web/dist \
./backend/musicx
```

仅提供 API 时可以不设置 `MUSICX_WEB_DIR`（或指向不存在的目录），此时 API 正常工作，其余路径返回极简提示页。

### 前端

```bash
cd web
npm install
npm run dev      # http://localhost:5173，/api 代理到 http://127.0.0.1:8080
npm run build    # 产物输出到 web/dist，可由 Go 后端直接托管
```

`MUSICX_API_TARGET` 可覆盖开发代理目标地址。

## Android 客户端

仓库内 `android/` 目录提供原生 Android 客户端（包名 `com.musicx.app`，最低 Android 8.0 / API 26，编译目标 API 36），直接复用本文档描述的 `/api/v1`，无需修改服务端。

- 支持登录、首页、歌曲/专辑/歌手浏览、搜索、收藏、歌单管理（含封面与排序）、历史/排行、后台播放与锁屏控制、断点续播、转码播放与逻辑进度拖动。
- 不包含管理员后台与离线下载；详细功能、架构、构建命令、发布签名和已知限制见 [docs/android.md](docs/android.md)。
- 当前版本 `0.1.1`（由 `android/gradle.properties` 的 `musicx.versionName` / `musicx.versionCode` 控制，独立于服务端版本）；快速构建：`cd android && .\gradlew.bat :app:assembleDebug`（需要 JDK 17、Android SDK Platform 36；首次下载依赖可参考文档配置代理）。
- 测试与发布：`:app:testDebugUnitTest`（含离线 Compose UI 测试）、`:app:lintDebug`、`:app:assembleDebugAndroidTest`、`:app:assembleRelease`（通过 `MUSICX_RELEASE_*` 环境变量提供发布签名，启用 R8 压缩与资源压缩）；GitHub Actions 工作流 `.github/workflows/android-ci.yml` 会自动执行上述测试与构建。

## 版本与发布标签

服务端与 Android 客户端使用独立的版本线，互不影响：

- **服务端（Go 后端 + Web 前端）**：共用仓库根 `VERSION` 的 SemVer 版本（当前 `0.1.0`）。推送 `vX.Y.Z` 标签会构建并推送 Docker Hub 镜像 `malcolmli/musicx`（同时打上 `vX.Y.Z` 与 `latest` 标签），并通过 `-ldflags` 注入 `server.Version`。
- **Android 客户端**：独立使用 `android/gradle.properties` 中的 `musicx.versionName` 与 `musicx.versionCode`。推送 `android-vX.Y.Z` 标签触发 Android CI 发布构建，工作流会校验标签与 `musicx.versionName` 一致；配置发布签名 Secrets 后会自动签名、校验并发布 GitHub Release APK（详见 `docs/android.md`）；每次对外发布需手动递增 `musicx.versionCode`。
- 发布标签前缀不同，服务端标签 `vX.Y.Z` 不会触发 Android 发布构建，`android-vX.Y.Z` 也不会触发 Docker 镜像发布。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MUSICX_ADDR` | `:8080` | HTTP 监听地址 |
| `MUSICX_DATA_DIR` | `./data` | 数据目录：`music.db`、`covers/`、`backups/` |
| `MUSICX_WEB_DIR` | `./web/dist` | 前端静态资源目录（镜像内为 `/app/web`） |
| `MUSICX_MEDIA_DIR` | `./media` | 启动时自动注册为默认音乐库的目录（存在且为目录时生效） |
| `MUSICX_ADMIN_USER` | `admin` | 环境变量引导创建管理员时使用的用户名 |
| `MUSICX_ADMIN_PASSWORD` | 空 | 设置后，在尚无任何用户时自动创建管理员（至少 8 位）；创建后会从进程环境变量中清除 |
| `MUSICX_AUTO_SCAN` | `true` | 启动后是否自动扫描默认音乐库 |
| `MUSICX_MAX_TRANSCODES` | `2` | 全局并发转码上限 |
| `MUSICX_MAX_TRANSCODES_PER_USER` | `1` | 单用户并发转码上限 |
| `MUSICX_SESSION_TTL_DAYS` | `30` | 会话有效期（天） |
| `MUSICX_FFMPEG` | `ffmpeg` | ffmpeg 可执行文件路径 |
| `MUSICX_FFPROBE` | `ffprobe` | ffprobe 可执行文件路径 |
| `MUSICX_ALLOW_OPEN_REGISTRATION` | `false` | 是否开放自助注册（注册用户默认为普通用户且无任何音乐库权限） |
| `MUSICX_LOG_LEVEL` | `info` | `info` 或 `debug` |

## 音乐库与扫描

- 支持扫描的扩展名：`.mp3 .flac .m4a .aac .ogg .oga .opus .wav .aiff .aif .wma .ape .dsf .dff .mka .webm`。扫描时忽略隐藏文件以及隐藏目录、以 `@` 开头的目录（如 `@eaDir`）和 `#recycle`、`$RECYCLE.BIN`、`lost+found`、`System Volume Information`、`__MACOSX`。
- 标签读取优先使用 ffprobe 返回的格式/流标签，缺失标题时回退为文件名（去掉扩展名与常见音轨号前缀），缺失歌手/专辑时记为「未知歌手」/「未知专辑」。
- 旧式标签编码修复：部分 MP3/APE 文件以 GBK / GB18030 或 Big5 写入 ID3 标签却声明为 ISO-8859-1，ffprobe 会按 Latin-1 输出乱码；扫描时会自动识别并还原为正确的中文/日文文本，同时修复被误读为 Latin-1 的 UTF-8 标签、内嵌歌词与 `.lrc` 歌词文件。探测版本升级后，下次扫描会自动重新探测未变化的文件。
- 同一目录下多个歌手用 `;`、`/` 等分隔时会拆分为多个歌手关联；`专辑艺人` 缺失时回退为首位歌手。
- 封面来源：音频内嵌封面 > 同名图片（`<音频文件名>.jpg/.png/.webp`）> 目录封面（`cover` / `folder` / `front` / `album` / `albumart` / `albumartsmall`，扩展名 `.jpg .jpeg .png .webp`，不区分大小写）。所有封面统一转为 JPEG 并缓存在 `<DataDir>/covers/`；没有封面的资源返回确定性的 SVG 占位图（带首字母），不会 404。
- 歌词来源：内嵌歌词标签 > 同名 `.lrc` 文件（UTF-8，去除 BOM）。无歌词时返回空字符串。
- **增量扫描**：文件大小和修改时间都未变化则跳过；变化则重新探测并保留原曲目 ID（歌单、收藏、历史不丢失）；文件消失记为缺失并立即从所有列表/搜索/播放接口隐藏；文件恢复后（大小与修改时间变化）会重新出现并沿用原 ID。损坏文件计入 `errors`，不影响其他文件。
- 扫描进度通过轮询 `GET /api/v1/admin/scans/{id}` 获取。
- **自动扫描频率**：每个媒体库可设置 `off`（不启用）、`realtime`（实时监听目录变化，防抖后自动扫描）、`30m` / `6h` / `12h` / `24h`（按上次扫描时间定时补扫）。后台调度器每 15 秒检查一次到期任务；修改频率后立即生效。
- **扫描全部**：在「设置 → 媒体库与扫描」点击「扫描全部」或调用 `POST /api/v1/admin/libraries/scan-all`，会为所有未在扫描/排队中的媒体库创建任务并依次执行；正在扫描的任务不会被重复创建。
- 数据库表与字段备注见迁移文件 `backend/internal/store/migrations/*.sql` 中的行内注释以及 [`docs/database.md`](docs/database.md)。

## 播放与转码

- 原生流：`GET /api/v1/tracks/{id}/stream`，支持 `Range`、`Content-Range`、`206`、`416`，并返回正确的 `Content-Type`（`audio/mpeg`、`audio/flac`、`audio/mp4`、`audio/ogg`、`audio/wav`、`audio/x-ms-wma` 等）。`?download=1` 强制以附件下载。
- 转码流：`GET /api/v1/tracks/{id}/transcode?format=mp3|aac&bitrate=original|128|192|256|320&start=<秒>`。
  - `format` 默认 `mp3`；`bitrate=original`（前端默认）按源曲目码率归一到支持的档位，缺省时按 `192` 处理；非法的 `start` 按 0 处理。
  - 响应 `Cache-Control: no-store`，`inline` 文件名；转码立即失败且没有任何输出时返回 `502 transcode_failed`；当 FFmpeg 不可用时返回 `503 ffmpeg_unavailable`。
  - 需要排队超过 5 秒时返回 `429 transcode_busy`（带 `Retry-After`）。
  - 转码完成后的文件按「曲目 ID + 文件修改时间/大小 + 格式 + 码率 + 起播偏移」缓存到 `<DataDir>/transcode-cache/`，响应头 `X-Transcode-Cache` 为 `hit` 或 `miss`；命中缓存后支持 `Range` 请求。缓存上限（1/4/8/16 GB）与自动清理周期（7/14/21 天）由管理员在设置页配置，也可手动清空。
- 前端优先使用原生流（依据 `canPlayType`），对不受支持的格式使用转码流；若原生流播放发生解码错误，会自动切换到转码流重试一次。

## 用户与权限模型

- **管理员**默认可以访问所有音乐库；**普通用户**可以访问已设置为「普通用户可见」的媒体库（无需逐个授权，包括之后新建的普通用户），以及通过 `library_ids` 显式授权的媒体库。新建音乐库或编辑已有媒体库时都可勾选「授权给普通用户」/「普通用户可见」，取消后恢复为仅管理员与显式授权用户可见；删除音乐库会清除相关授权及其曲目。
- 授权变更立即生效，无需重新登录（每次请求都会从数据库读取用户与权限）。
- 权限判定：
  - 列表（歌曲/专辑/歌手/首页/搜索）只统计和返回可见音乐库内的数据。
  - 对不可见或不存在资源的任何操作（详情、流、封面、歌词、转码、收藏、进度、播放记录、将曲目加入歌单）一律返回 `404 not_found`，不泄露资源是否存在。
  - 专辑与歌手只要在某音乐库中仍有可见曲目才会出现。
- 管理接口 `/api/v1/admin/*` 仅管理员可访问，普通用户返回 `403 forbidden`。
- 用户被禁用或被降级为普通用户时，其所有会话立即失效；管理员不能降级或禁用最后一个管理员（`409 last_admin`）。
- 修改密码会使该用户的其他会话全部失效（当前会话保留）。

## 备份与恢复

- 在「设置 → 数据备份」点击创建，或调用 `POST /api/v1/admin/backups`。服务执行 `VACUUM INTO` 在 `<DataDir>/backups/` 下生成 `musicx-YYYYMMDD-HHMMSS.db`（同一秒内重复创建会自动追加 `-2`、`-3` 后缀），返回名称、大小与创建时间。
- 恢复步骤：

  ```bash
  docker compose stop musicx
  cp ./data/music.db ./data/music.db.bak          # 可选：保留当前库
  cp ./data/backups/musicx-YYYYMMDD-HHMMSS.db ./data/music.db
  rm -f ./data/music.db-wal ./data/music.db-shm
  docker compose start musicx
  ```

  恢复后封面缓存目录 `covers/` 可以保留（按曲目/专辑/歌手 ID 缓存），也可以删除让其自动重建。

## 测试

```bash
cd backend

# 单元测试（无需 FFmpeg）
go test ./internal/media/

# 完整测试（含扫描、转码、权限隔离、播放流与增量扫描的集成测试）
MUSICX_TEST_FFMPEG=/path/to/ffmpeg MUSICX_TEST_FFPROBE=/path/to/ffprobe go test ./...
```

- 未设置 `MUSICX_TEST_FFMPEG` / `MUSICX_TEST_FFPROBE` 时会尝试在 `PATH` 中查找；找不到时依赖 FFmpeg 的集成测试会自动跳过。
- 集成测试位于 `backend/internal/server/`：`auth_test.go`（初始化/登录/CSRF/限流/会话失效/最后管理员/开放注册）、`scan_test.go`（增量扫描、缺失恢复、错误记录）、`e2e_test.go`（目录/搜索/歌词、Range 流、转码、用户隔离与授权、收藏/历史/进度、歌单、备份、后台管理）。
- 项目内置通用 Agent 技能 `.agents/skills/`（`musicx-dev` 与 `android-client-dev`，OpenCode 等 agent 可自动发现）。其中 `musicx-dev` 整理了项目核心上下文与线上部署、数据库检查、临时管理员会话、Chrome CDP 截图/UI 回归等脚本；本地凭据与运行时文件放在该技能目录的 `local.env` 和 `runtime/`（已由 `.gitignore` 忽略，模板见 `local.env.example`，切勿提交真实凭据）。

## API 概览

所有接口位于 `/api/v1`，除 `GET` 外的请求必须携带请求头 `X-Requested-With: MusicX`（否则 `403 csrf`）。错误响应形如 `{"error":{"code":"...","message":"..."}}`；分页列表返回 `{items,total,page,page_size}`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 健康检查（无需登录） |
| GET | `/auth/status` | 是否仍需初始化、是否开放注册 |
| POST | `/auth/setup` | 首次初始化管理员（仅无用户时） |
| POST | `/auth/login` / `/auth/logout` | 登录 / 登出 |
| POST | `/auth/register` | 自助注册（仅开放注册时） |
| GET/PATCH | `/me` | 当前用户信息与可见音乐库 / 修改昵称、头像（`avatar` 传空字符串恢复系统默认头像） |
| POST | `/me/password` | 修改密码 |
| GET | `/home` | 首页聚合数据 |
| GET | `/libraries` | 当前用户可见的音乐库 |
| GET | `/tracks`、`/tracks/{id}` | 歌曲列表（支持 `q`、`sort=title\|artist\|album\|recent`、`favorite=true`、`album_id`、`artist_id`、分页）/ 详情 |
| GET | `/tracks/{id}/stream` \| `/transcode` \| `/cover` \| `/lyrics` | 原生流 / 实时转码 / 封面 / 歌词 |
| PUT/DELETE | `/tracks/{id}/favorite` | 收藏 / 取消收藏 |
| POST | `/tracks/{id}/progress` \| `/played` | 保存播放进度 / 记录一次播放 |
| GET | `/favorites`、`/history`、`/history/rankings`；DELETE `/history` | 收藏列表、最近播放历史（按歌曲去重，最多返回最近 100 首）、听歌排行（按全部时间播放次数倒序，支持分页；清空历史不影响排行）、清空最近播放记录 |
| GET | `/albums`、`/albums/{id}`、`/albums/{id}/cover` | 专辑列表 / 详情 / 封面 |
| GET | `/artists`、`/artists/{id}`、`/artists/{id}/cover` | 歌手列表 / 详情 / 封面 |
| GET | `/search?q=` | 搜索歌曲、专辑、歌手 |
| GET/POST | `/playlists`；GET/PATCH/DELETE `/playlists/{id}` | 歌单列表（`track_id` 查询参数会为每个歌单返回 `has_track` 标记歌曲是否已存在）、创建、详情、编辑、删除 |
| POST/DELETE | `/playlists/{id}/tracks`、`/playlists/{id}/tracks/{trackId}` | 添加（单曲或 `track_ids` 批量，重复添加无副作用且不会改变歌单排序）/ 移除曲目 |
| PUT | `/playlists/{id}/order` | 调整曲目顺序 |
| GET/PUT | `/playlists/{id}/cover` | 获取歌单封面 / 设置歌单封面：`track_id` 选择歌单内带封面的歌曲，`image` 上传 PNG/JPG/WebP data URL，空对象恢复自动封面 |
| GET/POST/PATCH/DELETE | `/admin/libraries`、`/admin/libraries/{id}` | 音乐库管理（创建/更新支持 `scan_frequency`；`grant_all_users` 设为 true 后所有普通用户（含之后新建用户）无需单独授权即可访问） |
| POST | `/admin/libraries/{id}/scan` | 触发扫描（`202`，已有扫描进行中返回 `409 scan_running`） |
| POST | `/admin/libraries/scan-all` | 一键扫描所有媒体库，任务入队依次执行（`202`，返回 `{items,count}`） |
| GET | `/admin/scans`、`/admin/scans/{id}`、`/admin/scans/{id}/errors` | 扫描历史、进度、错误明细 |
| GET/POST/PATCH/DELETE | `/admin/users`、`/admin/users/{id}` | 用户管理：创建/编辑（支持 `avatar` 头像数据 URL）、角色、禁用、密码重置、音乐库授权、删除用户及其全部关联数据（不能删除当前账号） |
| GET/POST | `/admin/backups` | 备份列表 / 创建备份 |
| GET | `/settings/transcode-cache` | 转码缓存用量与上限/清理周期（登录用户可见） |
| PUT/DELETE | `/admin/settings/transcode-cache` | 管理员设置缓存上限/清理周期或清空缓存 |

## V1 范围与已知限制

- 不包含：有声书、MV、DLNA、P2P、外部刮削、无缝播放/淡入淡出/均衡器、音源下载（原生 Android 客户端见上文，不含管理后台与离线下载）。
- 转码定位通过 `start` 秒偏移实现，前端拖动进度条后会以新偏移重新发起转码流请求；转码流本身不支持字节范围请求，也不走 HTTP 缓存。
- 旧版浏览器对 FLAC/OGG/M4A 的原生支持不一致时，前端会按 `canPlayType` 判断并自动回退到转码流。
- 转码与封面抽取需要 FFmpeg；Docker 镜像已内置，本地运行时需自行安装并确保 `ffmpeg` / `ffprobe` 可用。
- 封面缓存与数据库按单实例设计：同一 `MUSICX_DATA_DIR` 请只运行一个 MusicX 进程。

## 许可证

MusicX 以 [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0）发布。

你可以在 AGPL-3.0 条款下自由使用、修改与分发本项目；但若把修改后的版本作为网络服务提供给他人使用，必须以同一许可证公开你修改后的完整源码。

镜像内置的 FFmpeg / ffprobe 由 Alpine 软件源提供，遵循其自身的许可条款，不属于本项目许可证的覆盖范围。
