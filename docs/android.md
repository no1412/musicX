# MusicX Android 客户端

原生 Android 客户端（Kotlin + Jetpack Compose + Media3），直接复用现有 `/api/v1` 后端，不需要修改服务端。

## 支持范围（v1）

- 账号：单页登录/注册——同一页填写服务器地址、用户名、密码，提交时自动连接或切换服务器并登录，无需分两步操作；会话 Cookie 持久化、退出登录、修改昵称/头像/密码。
- 浏览：首页统计/继续收听/最近添加/专辑/歌单、歌曲/专辑/歌手分页列表、专辑与歌手详情、全文搜索；资料库内支持歌曲/专辑/歌手筛选与歌曲排序（最近添加/标题/歌手/专辑），搜索支持全部/歌曲/专辑/歌手分类筛选；搜索状态（关键词、分类、结果、滚动位置）在进入播放页返回后保留，不重新丢失结果。
- 登录页适配输入法：键盘弹出时页面自动避让并滚动到密码框与登录按钮，避免密码框被遮挡。
- 应用图标：自适应图标（含 Android 13 单色主题图标）与 Web 端 `favicon.svg` 视觉一致——暖白/奶油渐变底、橙色音符与红色 X 标记。
- 播放：原生格式直连 `/stream`（Range/206 拖动），APE/WMA/DSF 等格式通过 `/transcode` 转码 MP3；转码流使用逻辑时间轴支持拖动（重新以 `start` 参数请求）。
- 正在播放页面：采用写实圆形唱片机样式——唱片整体在页面内容区上下居中并放大显示（封面圆标占播放器宽度约 49%），外层炭灰托盘环 + 内层黑色黑胶、细密同心沟槽、柔和径向渐变与投影；唱臂底座位于唱片正上方居中，白色弧形唱臂带配重/唱头/唱针，播放时落到唱片右上方，暂停时向右上方抬起移开。页面背景用 AndroidX Palette 提取当前封面的主要颜色（dominant/vibrant/muted swatch 回退），与主题背景混合成由主色到背景色的渐变；歌曲开始播放时即后台预取并按歌曲缓存主色，进入正在播放页直接使用已就绪颜色渲染，切歌时颜色平滑过渡，不再先闪白再跳色。歌曲信息与播放/队列/定时/歌单/信息操作固定在屏幕底部。点击唱片切换为歌词视图：歌词直接替换唱片区域且无边框，**上下范围扩展为页面头以下到歌曲名以上**，字号加大（当前行高亮更大），点击任意歌词行或右上角「唱片」按钮可切回唱片；带时间标签的 LRC 歌词按播放进度高亮当前行（手动滑动后 4 秒内暂停自动滚动），纯文本歌词滚动展示。正在播放页改为覆盖在上一页面之上的抽屉层：唱片模式下在页面任意位置下滑时整页向下滑动并露出上方上一页面的内容，带阴影与底部圆角，松手超过阈值即关闭（唱片不显示点击水波纹/选中阴影），歌词视图下滑改为滚动歌词、不触发返回。进度条为简洁细轨道 + 小圆点样式，支持点击/拖动定位并显示缓冲段。
- 播放队列：打开即直接以 90% 屏高的最完整形态展示（跳过半展开，不再需要滑动后二次拉伸）；队列标题显示已加载/总数，滚动到底部自动加载下一页并追加到队列，播放接近队尾时也会自动预加载。支持懒加载分页的来源包括随机播放全部（seed 稳定分页）、资料库歌曲、首页最近添加、收藏、最近播放与听歌排行；非随机来源再次从头播放时按原排序继续分页。
- 后台播放：`MediaSessionService` 前台服务、通知栏/锁屏媒体控制、音频焦点、耳机拔出暂停；支持定时关闭（15/30/45/60 分钟后自动暂停，可随时关闭），到点不会清空队列。
- 队列：播放全部、随机播放全部（`/tracks/random` 懒加载分页扩展）、顺序/列表循环/单曲循环、随机播放、下一首播放、加入队列、队列移除、队列面板自动定位当前歌曲、清空队列；按「服务器 + 账号」保存本地快照，启动后恢复并保持暂停。
- 个人数据：收藏、歌单创建/编辑/删除、添加/移除/上移下移排序、歌单内筛选歌曲、添加到歌单弹窗按名称/简介筛选、歌单封面（自动/歌曲/上传图片）、最近播放（支持播放全部与清空历史）、听歌排行、进度续播。
- 设置：转码码率（跟随原文件/128/192/256/320 kbps）、主题（跟随系统/深色/浅色）、清除当前账号队列快照、清除封面缓存、清除最近搜索、更换服务器。
- 暂不包含：管理员后台（媒体库扫描、用户管理、备份、转码缓存设置）、离线下载、歌词翻译/歌词搜索。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 语言/UI | Kotlin 2.2.21、Jetpack Compose（BOM 2025.12.01）、Material 3、Navigation Compose |
| 播放 | AndroidX Media3 1.8.1（ExoPlayer + MediaSessionService + OkHttpDataSource） |
| 网络 | OkHttp 4.12.0 + kotlinx.serialization JSON（SnakeCase 命名策略） |
| 图片 | Coil 2.7.0 + `coil-svg`，与 API 共用带 Cookie 的 OkHttpClient |
| 构建 | AGP 8.13.2、Gradle 8.13、JDK 17、compileSdk/targetSdk 36、minSdk 26、版本 `0.1.0`（versionCode 1，由 `android/gradle.properties` 独立控制） |
| 依赖注入 | 手动容器 `AppContainer`（Application 级单例），无代码生成依赖 |

包名：`com.musicx.app`。

## 目录结构

```text
android/
├── app/src/main/java/com/musicx/app/
│   ├── MainActivity.kt / MusicXApp.kt
│   ├── core/
│   │   ├── AppContainer.kt / AppPrefs.kt / SessionManager.kt
│   │   ├── model/Models.kt
│   │   └── network/ApiClient.kt        # CookieJar、CSRF 拦截器、统一错误解析
│   ├── playback/
│   │   ├── PlaybackManager.kt          # ExoPlayer、逻辑时间轴、队列、进度上报、快照
│   │   ├── PlaybackService.kt          # MediaSessionService
│   │   ├── PlaybackSnapshotStore.kt
│   │   └── SourceResolver.kt
│   └── ui/
│       ├── MusicXRoot.kt               # 认证路由 + 主导航（底部 Tab + 迷你播放条）
│       ├── ImageUtils.kt               # 头像/封面裁剪压缩为 ≤512KB data URL
│       ├── Format.kt / theme/Theme.kt
│       ├── components/                 # TrackRow、AddToPlaylistSheet、CoverImage、MiniPlayer 等
│       └── screens/                    # Auth/Home/Library/Search/Detail/Playlists/Mine/Settings/NowPlaying
├── app/src/test/...                    # JVM 单元测试 + Robolectric Compose UI 测试
├── app/src/androidTest/...             # 可选的真机集成测试（缺少账号参数时自动跳过）
├── app/proguard-rules.pro              # R8 混淆保留规则（kotlinx.serialization）
├── gradle/libs.versions.toml
└── 构建与发布命令见下
```

## 关键实现说明

### 鉴权与网络

- 后端使用 HttpOnly Cookie 会话和 `X-Requested-With: MusicX` CSRF 头。客户端用持久化 `CookieJar` 保存 Cookie（应用私有 SharedPreferences），OkHttp 拦截器为所有非 GET/HEAD 请求统一附加 CSRF 头。
- 统一处理错误信封 `{ "error": { "code", "message" } }`；非认证接口或 `/me` 返回 401 时触发全局会话失效：停止播放、清理图片缓存并返回登录页。
- 允许局域网 HTTP 明文（`usesCleartextTraffic=true`）；应用私有数据关闭系统备份（`allowBackup=false`）。生产环境仍推荐 HTTPS 反向代理。

### 播放源与转码逻辑时间轴

- 原生格式：`mp3 / flac / m4a(mp4) / aac / ogg(oga/opus) / wav / webm` 请求 `/stream`，由 ExoPlayer 原生使用 Range/206 拖动。
- 其余格式请求 `/transcode?format=mp3&bitrate=original|<kbps>&start=<秒>`。
- 转码缓存未命中时响应是连续流，不支持 Range。客户端维护逻辑进度：
  - 原生：`逻辑位置 = ExoPlayer 位置`
  - 转码：`逻辑位置 = transcodeStart + ExoPlayer 相对位置`
  - 时长以曲目元数据 `duration_ms` 为准。
- 拖拽转码流：防抖后取消旧请求，以目标位置作为新的 `start` 参数重新创建 MediaItem，并以 `ForwardingPlayer` 包装后提供给 MediaSession，保证通知栏/锁屏/蓝牙的 seek 同样使用逻辑时间轴。
- 原生播放失败自动降级转码一次；`429 transcode_busy` 自动重试（最多 3 次，间隔 2.5 秒）；`401/404/5xx` 给出明确错误文案；服务器默认单用户并发转码为 1，切歌/seek 时先停止旧连接。
- 进度上报与原 Web 端一致：播放中满足条件时节流 `POST /progress`；达到 `min(20秒, 半首时长)` 时上报 `/played`；播完上报 `/progress 0` 与完成记录（已上报过则不重复记录历史）。
- 通知栏/锁屏封面：由于系统媒体通知不经 OkHttp CookieJar，切换曲目前先用共享客户端下载封面字节并写入 `MediaMetadata.artworkData`。

### 本地持久化

- 播放队列快照文件：`filesDir/playback/snapshot_<server+user hash>.json`，包含队列、原始队列、索引、随机/循环、码率、逻辑进度、当前模式、转码偏移和懒加载随机种子；登录后只加载当前账号的快照，保持暂停不自动播放。
- 退出登录/切换服务器会停止播放、保存快照（显式清除队列时除外）、清理 Cookie 与 Coil 图片缓存。
- 其他设置（服务器地址、主题、转码码率、最近搜索）保存在应用私有 SharedPreferences。

## 构建与运行

### 环境要求

- JDK 17（当前机器：`D:\soft\soft_64\Java\jdk-17.0.2`）
- Android SDK Platform 36、Build-Tools 36.0.0、Platform-Tools
- Android Studio 或命令行；Gradle 使用仓库自带 Wrapper（Gradle 8.13）
- `android/local.properties` 配置 `sdk.dir`（已忽略，不提交）

### 代理

构建下载依赖需要访问 Google Maven、Maven Central 和 Gradle 发行包。代理配置建议放在用户目录 `~/.gradle/gradle.properties`（不要提交到仓库）：

```properties
systemProp.http.proxyHost=192.168.1.12
systemProp.http.proxyPort=7890
systemProp.https.proxyHost=192.168.1.12
systemProp.https.proxyPort=7890
systemProp.http.nonProxyHosts=localhost|127.0.0.1|192.168.1.*
```

首次下载 Wrapper 或从 IDE 同步时，也可在 Android Studio 的 HTTP Proxy 设置里配置同一代理。应用运行访问 MusicX 服务走局域网直连，不需要经过代理。

### 命令

```powershell
cd android
$env:JAVA_HOME='D:\soft\soft_64\Java\jdk-17.0.2'

.\gradlew.bat :app:testDebugUnitTest           # JVM 单元测试（含 Robolectric Compose UI 测试）
.\gradlew.bat :app:lintDebug                   # Android Lint
.\gradlew.bat :app:assembleDebug               # 产物 app/build/outputs/apk/debug/app-debug.apk
.\gradlew.bat :app:assembleDebugAndroidTest    # 产物 app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
.\gradlew.bat :app:assembleRelease             # 产物 app/build/outputs/apk/release/app-release*.apk
```

Robolectric 运行时依赖 `android-all-instrumented`（当前 `@Config(sdk = [35])` 对应 `15-robolectric-13954326-i7`）已固定配置在 `android/gradle/libs.versions.toml` 中：Gradle 提供 `syncRobolectricRuntimeDeps` 任务把 jar 同步到 `android/app/build/robolectric-deps`，单元测试通过 `robolectric.dependency.dir` 直接读取本地 jar 并设置 `robolectric.offline=true`，不再在测试执行时访问 Maven Central，避免 CI 网络抖动导致全部 Robolectric 测试失败。升级 Robolectric 版本或修改 `@Config(sdk = [...])` 时需同步更新 `robolectricAndroidAll` 版本。

安装到设备/模拟器：

```powershell
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

模拟器访问宿主机本地服务用 `10.0.2.2:<端口>`，访问线上服务填实际服务器地址（例如 `http://<服务器地址>:8008`）。真机需与服务器在同一局域网或 VPN。

### 发布构建与签名

Android 版本独立于服务端 `VERSION`，在 `android/gradle.properties` 中维护：

```properties
musicx.versionName=0.1.0
musicx.versionCode=1
```

每次对外发布需递增 `musicx.versionCode`（正整数），`musicx.versionName` 建议与发布标签 `android-vX.Y.Z` 保持一致。也可通过 Gradle 参数临时覆盖：`.\gradlew.bat :app:assembleRelease -Pmusicx.versionName=1.0.1 -Pmusicx.versionCode=2`。

Release 构建启用 R8 代码压缩/混淆与资源压缩（`isMinifyEnabled = true`、`isShrinkResources = true`），`proguard-rules.pro` 保留 kotlinx.serialization 生成的 serializer 与 companion 对象；混淆映射输出在 `android/app/build/outputs/mapping/release/mapping.txt`，发布时请归档该文件用于崩溃堆栈还原。

签名由四个环境变量控制（不要把 keystore 或口令写入仓库）：

- `MUSICX_RELEASE_STORE_FILE`：keystore 文件路径（相对 `android/` 或绝对路径）
- `MUSICX_RELEASE_STORE_PASSWORD`：keystore 口令
- `MUSICX_RELEASE_KEY_ALIAS`：密钥别名
- `MUSICX_RELEASE_KEY_PASSWORD`：密钥口令

四个变量全部配置后生成已签名 `app-release.apk`；只配置其中一部分时 Gradle 配置阶段会直接抛出明确错误，避免误产出未签名包；全部未配置时生成未签名 `app-release-unsigned.apk`（适合 CI 仅验证构建）。示例：

```powershell
cd android
$env:JAVA_HOME='D:\soft\soft_64\Java\jdk-17.0.2'
$env:MUSICX_RELEASE_STORE_FILE='C:\path\to\release.jks'
$env:MUSICX_RELEASE_STORE_PASSWORD='<keystore 口令>'
$env:MUSICX_RELEASE_KEY_ALIAS='<别名>'
$env:MUSICX_RELEASE_KEY_PASSWORD='<密钥口令>'
.\gradlew.bat :app:assembleRelease

# 校验签名与版本
& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --verbose --print-certs app\build\outputs\apk\release\app-release.apk
& "$env:ANDROID_HOME\build-tools\36.0.0\aapt2.exe" dump badging app\build\outputs\apk\release\app-release.apk
```

首次发布前请用 `keytool` 在仓库外自行生成并妥善备份发布 keystore（丢失后将无法覆盖升级已安装的客户端）；调试签名与发布签名不同，测试发布包前需先卸载调试版本。

### GitHub Actions 自动签名与发布

在 GitHub 仓库 **Settings → Secrets and variables → Actions** 配置四个 Repository secrets：

| Secret | 内容 |
| --- | --- |
| `MUSICX_RELEASE_KEYSTORE_BASE64` | 发布 keystore 文件的 Base64 字符串 |
| `MUSICX_RELEASE_STORE_PASSWORD` | keystore 口令 |
| `MUSICX_RELEASE_KEY_ALIAS` | 密钥别名 |
| `MUSICX_RELEASE_KEY_PASSWORD` | 密钥口令 |

PowerShell 生成 keystore 的 Base64：

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\keys\musicx-release.jks')) | Set-Clipboard
```

推送 `android-vX.Y.Z` 标签时，`.github/workflows/android-ci.yml` 会：

1. 校验标签版本与 `android/gradle.properties` 的 `musicx.versionName` 一致；
2. 检查四个 Secrets 是否齐全（缺失直接失败），把 Base64 解码到 runner 临时目录 `$RUNNER_TEMP/release.jks`，并注入 `MUSICX_RELEASE_*` 环境变量；
3. 构建已签名 Release APK；
4. 用 `apksigner` 校验签名（要求 v2 签名通过）；
5. 创建或更新 GitHub Release `android-vX.Y.Z`，上传 `musicx-android-X.Y.Z.apk`。

非标签构建不会注入签名 Secrets，仍执行未签名 Release 构建用于验证；keystore 与口令只在 runner 临时环境使用，不会进入仓库或上传的 artifact。

### 测试矩阵与 CI

GitHub Actions 工作流 `.github/workflows/android-ci.yml` 在分支提交（改动包含 `android/**` 或该工作流文件）、`android-v*.*.*` 标签推送、相关路径的 Pull Request 及手动触发时运行（JDK 17 + Android SDK Platform 36 / Build-Tools 36.0.0），执行 `:app:testDebugUnitTest`、`:app:lintDebug`、`:app:assembleDebug`、`:app:assembleDebugAndroidTest`、`:app:assembleRelease`，并上传 APK 产物；推送 `android-vX.Y.Z` 标签时还会校验标签版本与 `android/gradle.properties` 中的 `musicx.versionName` 一致，使用四个签名 Secrets 构建已签名 Release APK、校验证书，并自动创建或更新 GitHub Release 上传 `musicx-android-X.Y.Z.apk`。`.github/workflows/docker-publish.yml` 在 `main` 分支提交和服务端 `v*.*.*` 标签推送时构建并推送镜像，服务端与 Android 的发布标签互不触发。

本地/CI 离线测试矩阵：

- JVM 单元测试（26 个用例，12 个测试类）：Cookie 持久化、会话与服务器地址校验、偏好设置与最近搜索、播放队列恢复/定时关闭、快照序列化与按账号隔离、来源判定与转码逻辑时间轴、LRC 解析、格式化、Robolectric Activity/Application 启动，以及 `AuthScreenTest` 对单页登录/注册提交与提示文案的 Compose UI 测试（Robolectric + `createComposeRule`，无需网络与账号）。
- Android Lint（`:app:lintDebug`）。
- 构建校验：Debug APK、androidTest APK、Release APK（R8 压缩/资源压缩/签名配置检查）。
- 真机回归（可选，需临时测试账号与真机）：`HeadlessPlaybackTest`、`HeadlessPersonalDataTest`、`HeadlessQueuePagingTest` 已验证当前版本；`DeviceIntegrationTest`、`UiOptimizationTest` 在允许 instrumentation 启动 Activity 与注入手势的设备上运行。

### 本地测试账号

不要在真实账号上做收藏、进度、歌单、历史等写操作测试。请管理员创建临时普通测试用户，测试完成后按项目规范删除临时用户/测试数据，避免污染线上数据。

### 设备端集成测试（可选）

`android/app/src/androidTest` 内置需要临时测试账号参数的设备端测试，缺少 `mxServer` / `mxUser` / `mxPass` 参数时会自动跳过，不影响默认构建：

- `HeadlessPlaybackTest`：不启动 Activity，直接验证连接/登录/Cookie、首页接口、原生流播放与 seek、暂停恢复、APE 转码流播放与逻辑时间轴 seek，以及按 Home 后后台继续播放、`PlaybackService` 运行、MediaSession 注册和带歌曲标题的媒体通知。
- `HeadlessPersonalDataTest`：不启动 Activity，验证收藏、歌单 CRUD/加歌/移除/排序/封面、历史与排行清空隔离、昵称/头像/密码修改等 M4 个人数据链路。
- `HeadlessQueuePagingTest`：验证资料库分页队列按原排序续页（页面数据与队列顺序一致）以及随机播放全部队列按需追加下一页。
- `DeviceIntegrationTest`：Compose UI 端到端测试，覆盖单页登录、搜索、播放、两类播放源以及后台播放（需要设备允许 instrumentation 启动 Activity）。
- `UiOptimizationTest`：基于 UiAutomator 的可选 UI 回归，覆盖搜索返回结果保持、海报切换歌词、海报下滑返回（需要设备允许 UiAutomator 注入点击/滑动）。

```powershell
adb install -r app\build\outputs\apk\debug\app-debug.apk
adb install -r app\build\outputs\apk\androidTest\debug\app-debug-androidTest.apk
adb shell am instrument -w -e class com.musicx.app.HeadlessPlaybackTest `
  -e mxServer http://192.168.1.12:8008 -e mxUser <临时用户> -e mxPass <密码> `
  com.musicx.app.test/androidx.test.runner.AndroidJUnitRunner
```

部分小米/红米机型（MIUI）需要先在开发者选项中开启「USB安装」与「USB调试（安全设置）」，否则设备端 UI 自动化测试的 instrumentation Activity 启动或输入注入会被系统拦截（表现为 `Process crashed` / 点击无效）；此时可先运行不依赖 Activity 启动与手势注入的 `Headless*` 测试，并在开启该安全设置后重新执行完整 UI 测试。实测设备（Xiaomi 11 / Android 12 / MIUI 13）上三个 `Headless*` 测试通过；Debug 与签名 Release 包均可安装启动，Release 包正确显示登录页与版本号。

## 已知限制

- 局域网 HTTP 明文传输会暴露会话 Cookie，建议仅在可信内网使用，或通过 HTTPS 反向代理。
- 转码流暂停时会保持连接；服务器默认单用户并发转码为 1，长时间暂停后继续播放如遇超时或 429 会自动重试。
- 本地播放队列快照按账号隔离但未加密；共享设备上退出登录会停止播放并清理缓存，如需彻底清除可手动删除应用数据。
- 客户端不含管理员功能；媒体库扫描、用户管理请在网页端操作。
- 发布签名密钥需自行生成并妥善保管，仓库不包含任何 keystore。
