---
name: android-client-dev
description: 通用 Android 客户端（Kotlin + Compose + Gradle）开发、测试、发布签名、R8 压缩、GitHub Actions 与真机回归流程，并包含 MusicX Android 客户端的项目约定与 MIUI 真机限制。适用于 Android 构建发版、CI 触发条件调整、Compose/Robolectric 测试和真机测试排查。
---

# Android 客户端测试与发布

## 何时使用本技能

- 在本仓库开发或维护原生 Android 客户端（`android/`）。
- 需要执行 Android 单元测试、Compose UI 测试、Lint、真机回归或发布构建。
- 需要配置/排查 Release 签名、R8 混淆、GitHub Actions 触发条件。
- 需要判断某个改动是否影响 Android 构建、测试或发布产物。

跨项目复用时可替换“当前项目参数”和分支/账号约定，通用流程与排查项保持不变。

## 当前项目参数（其他项目可替换）

- 技术栈：Kotlin + Jetpack Compose + Media3/ExoPlayer + OkHttp + kotlinx.serialization。
- 包名：`com.musicx.app`；`minSdk 26`，`compileSdk/targetSdk 36`；JDK 17。
- 版本：Android 独立版本线，由 `android/gradle.properties` 的 `musicx.versionName`（当前 `0.1.0`）与 `musicx.versionCode`（当前 `1`）控制；不使用服务端 `VERSION`，发布标签为 `android-vX.Y.Z`。
- 本地 Android 依赖加载代理按环境配置，不要把代理、主机地址或凭据写入仓库。
- 仓库分支约定：`dev` 用于 Web / Android 日常开发与提交；`main` 作为稳定/发布分支，只同步已完成变更；除非明确要求，不执行 `git push`。
- 提交信息使用中文，提交后保持工作区干净。

## 不可违反的约束

- 不提交：`build/`、`.gradle/`、`*.apk`、`*.aab`、`*.keystore`、`*.jks`、`local.properties`、数据库、日志、`local.env`、`.env`、任何真实口令/Token/私钥/会话凭据。
- keystore 与签名口令只通过环境变量或本机安全位置提供；临时测试 keystore 放在仓库外，用完清理或妥善删除。
- 真机测试使用临时普通账号，不污染真实账号数据；测试完成后删除临时用户、清理临时会话和队列/历史等测试数据。
- 不要为客户端功能修改后端接口行为；客户端直接复用现有 API。
- 每轮收尾至少验证：Android 单元测试、Lint、Debug/AndroidTest/Release 构建；若仓库含后端/前端，同时跑后端测试与前端构建基线。

## 标准构建与测试命令

Windows PowerShell（路径按环境替换）：

```powershell
cd android
$env:JAVA_HOME = '<JDK 17 路径>'

.\gradlew.bat :app:testDebugUnitTest
.\gradlew.bat :app:lintDebug
.\gradlew.bat :app:assembleDebug
.\gradlew.bat :app:assembleDebugAndroidTest
.\gradlew.bat :app:assembleRelease
```

Linux / CI 使用 `./gradlew`：

```bash
cd android
./gradlew :app:testDebugUnitTest :app:lintDebug \
  :app:assembleDebug :app:assembleDebugAndroidTest :app:assembleRelease
```

产物位置：

- Debug APK：`android/app/build/outputs/apk/debug/app-debug.apk`
- AndroidTest APK：`android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk`
- Release APK：`android/app/build/outputs/apk/release/app-release*.apk`
- R8 映射：`android/app/build/outputs/mapping/release/mapping.txt`

## 测试策略

### 离线单元测试与 Compose UI 测试

- 优先把可在 JVM 执行的逻辑测试和 Compose UI 测试放到 `app/src/test`：
  - 普通 JUnit + Robolectric（`@RunWith(RobolectricTestRunner::class)`、`@Config(sdk = [...])`）。
  - Compose UI 测试使用 `createComposeRule()` + Robolectric `@GraphicsMode(NATIVE)`，不启动真机 Activity、不依赖网络/账号，适合 CI。
  - 测试依赖：`testImplementation(platform(libs.androidx.compose.bom))`、`testImplementation(libs.androidx.compose.ui.test.junit4)`。
  - `android { testOptions { unitTests.isIncludeAndroidResources = true; animationsDisabled = true } }`。
  - Robolectric 的 `android-all-instrumented` 运行时 jar 不要依赖测试执行时联网下载：在 `libs.versions.toml` 固定 `robolectricAndroidAll` 版本（须与 `@Config(sdk = [...])` 及 Robolectric 版本匹配），用独立 Gradle configuration + `Sync` 任务复制到 `build/robolectric-deps`，并给所有 `Test` 任务设置 `robolectric.dependency.dir` 与 `robolectric.offline=true`；升级 Robolectric 或 SDK 时同步更新该版本。
- 常见测试点：
  - 存储/偏好/会话 URL 归一化与拒绝非法输入（只允许 `http/https`，空值和带非 HTTP scheme 应返回失败）。
  - 播放队列快照序列化、按服务器+账号隔离、覆盖与精准清除。
  - 播放恢复、定时关闭、转码逻辑时间轴、LRC 解析、格式化等纯逻辑。
  - 认证页等关键 Compose 交互：用语义节点（`hasSetTextAction()`、`onNodeWithText`、`onAllNodesWithText`）查找，点击屏幕外按钮前先 `performScrollTo()`。
- Compose 测试节点数量断言使用 `assertCountEquals`；可输入框通常用 `hasSetTextAction()` 定位，不要依赖下标假设页面无额外输入框。

### 设备端测试（可选）

- 依赖临时账号的真机测试用 instrumentation 参数传入服务器/账号/密码，并在参数缺失时 `Assume.assumeTrue(...)` 跳过，保证默认构建与 CI 不被阻塞。
- 将不依赖 Activity 的测试（登录/Cookie、API、播放、转码 seek、收藏/歌单/历史、队列分页等）做成 Headless instrumentation 测试，在 MIUI 等限制 Activity 启动的 ROM 上也能验证核心链路。
- UI 端到端测试使用 Compose semantics 或 UiAutomator；UI 自动化前先确认设备允许 instrumentation 启动 Activity 和手势注入。
- 安装与运行模式（参数名按项目替换）：

```powershell
adb install -r app\build\outputs\apk\debug\app-debug.apk
adb install -r app\build\outputs\apk\androidTest\debug\app-debug-androidTest.apk
adb shell am force-stop <applicationId>
adb shell am instrument -w -r `
  -e class <test.package.TestClass> `
  -e mxServer <server-url> -e mxUser <temp-user> -e mxPass <temp-password> `
  <applicationId>.test/androidx.test.runner.AndroidJUnitRunner
```

- 真机测试优先级：先跑全部 Headless 测试，再跑 UI 测试；记录每个测试类结果与设备限制。
- 不要使用真实账号做写操作测试；创建临时账号后无论成功失败都在收尾阶段删除，并关闭临时会话。

## Release 签名与 R8

### 签名配置原则

- 用四个环境变量控制发布签名，避免把密钥写进 Gradle 文件：
  - `MUSICX_RELEASE_STORE_FILE`
  - `MUSICX_RELEASE_STORE_PASSWORD`
  - `MUSICX_RELEASE_KEY_ALIAS`
  - `MUSICX_RELEASE_KEY_PASSWORD`
- 校验策略：
  - 四个变量任意缺失（部分配置）时在 Gradle 配置阶段抛出明确错误，防止误产出未签名包。
  - 四个变量都未配置时允许生成未签名 Release（适合 CI 只验证构建）。
  - keystore 路径不存在时给出明确错误；路径支持相对 `android/` 或绝对路径。
- 发布 keystore 需自行生成并备份，仓库不保存任何 keystore。

### GitHub Actions 签名与 Release

- Repository Secrets：
  - `MUSICX_RELEASE_KEYSTORE_BASE64`：keystore 的 Base64
  - `MUSICX_RELEASE_STORE_PASSWORD`
  - `MUSICX_RELEASE_KEY_ALIAS`
  - `MUSICX_RELEASE_KEY_PASSWORD`
- 标签推送 `android-vX.Y.Z` 时：校验标签版本 → 检查四个 Secrets → 解码 keystore 到 `$RUNNER_TEMP` 并写入 `GITHUB_ENV` → 签名构建 → `apksigner` 校验 v2 签名 → `gh release create/upload` 上传 `musicx-android-X.Y.Z.apk`。
- 非标签构建不注入签名 Secrets（产出未签名 Release 仅作验证）。
- 工作流需 `permissions: contents: write` 才能创建/更新 GitHub Release。

### R8 压缩与资源压缩

- Release 启用：
  - `isMinifyEnabled = true`
  - `isShrinkResources = true`
  - ProGuard 文件：`proguard-android-optimize.txt` + `proguard-rules.pro`
- 使用 `kotlinx.serialization` 时在 `proguard-rules.pro` 保留生成 serializer 与 companion 对象，避免 Release 运行时 JSON 反序列化失败。
- 归档 `app/build/outputs/mapping/release/mapping.txt`，用于还原混淆后的崩溃堆栈。

### 发布校验

```powershell
# 使用本机 Android SDK build-tools 下的 apksigner / aapt2
& "$env:ANDROID_HOME\build-tools\<version>\apksigner.bat" verify --verbose --print-certs `
  app\build\outputs\apk\release\app-release.apk
& "$env:ANDROID_HOME\build-tools\<version>\aapt2.exe" dump badging `
  app\build\outputs\apk\release\app-release.apk
```

- 检查 v2/v3 签名验证通过、包名、`versionName`、`versionCode`、`minSdk`/`targetSdk` 正确。
- 检查 R8 mapping 中仍保留所需的 serializer/companion 类。
- Debug 与发布签名不同：安装已签名 Release 前需先卸载 Debug 版本（`adb uninstall <applicationId>`），避免 `INSTALL_FAILED_UPDATE_INCOMPATIBLE`。
- 安装 Release 后至少验证冷启动与首屏渲染、进程无崩溃（`adb logcat -d -b crash`）和版本号；若设备可操作，再补充登录与播放冒烟。

## 真机与 ROM 限制（尤其 MIUI）

- 部分小米/红米 MIUI 默认限制：
  - `adb shell pm clear` 可能报 `SecurityException: ... CLEAR_APP_USER_DATA`。
  - `adb shell input ...` / UiAutomator 手势注入可能被拒绝或点击无效。
  - instrumentation 启动 Activity 可能直接 `Process crashed`（即使 `adb shell am start` 手动启动正常）。
- 处理方式：
  - 不把这些现象直接当成应用崩溃；通过 logcat、`dumpsys window`、手动 `am start`、Headless 测试交叉验证。
  - 需要清理应用数据时可用“卸载后重新安装”（会同时清掉测试 APK，必要时一并重装）。
  - MIUI 开发者选项中开启「USB 安装」和「USB 调试（安全设置）」后再跑完整 Activity/手势 UI 测试；在文档中记录限制与已通过的 Headless 测试范围。
- Windows 下 PowerShell 运行 `npm` 可能被 `npm.ps1` 执行策略拦截，改用 `npm.cmd` 或 `cmd /c npm`。
- PowerShell 输出中文乱码时可设置 `$env:PYTHONIOENCODING='utf-8'` 和 `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8`。
- Git 出现 CRLF 警告属正常，不要因此提交换行符大范围变动。

## GitHub Actions 触发条件与配置

- `on.push` 下 `branches` 与 `tags` 是“或”关系；同一事件中若同时写 `branches` 和 `paths`，分支推送需要两者都匹配（且关系）。
- 标签推送不评估 `paths` 过滤，标签会直接触发。
- 服务端与 Android 版本线分离：服务端发布标签 `vX.Y.Z`，Android 发布标签 `android-vX.Y.Z`，避免一个端的发布触发另一个端的工作流。
- `pull_request.paths` 可按改动路径过滤 PR CI；`workflow_dispatch` 提供手动触发。
- 节省 CI 时间：Android CI 使用 `paths` 只匹配 `android/**` 和该工作流文件；Docker/发布工作流若需要每次 `main` 提交发布最新镜像，则只写 `branches` + `tags` 不加 `paths`。
- 推荐触发示例：

```yaml
on:
  push:
    tags: ['android-v*.*.*']
    paths:
      - 'android/**'
      - '.github/workflows/android-ci.yml'
  pull_request:
    paths:
      - 'android/**'
      - '.github/workflows/android-ci.yml'
  workflow_dispatch:
```

- Android 发布标签推送时校验标签版本（去掉 `android-v` 前缀）与 `android/gradle.properties` 的 `musicx.versionName` 一致，避免客户端版本与标签不一致。
- Android CI 步骤模板：Checkout → 校验发布标签版本 → 准备签名 Secrets（仅标签发布）→ JDK 17（temurin）→ `android-actions/setup-android@v4`（`packages: 'platform-tools'`，不要安装已下线的 `tools` 包）→ `sdkmanager --licenses` 并安装 `platforms;android-36`、`build-tools;36.0.0` → `gradle/actions/setup-gradle@v4` → Gradle 测试/Lint/构建 → 校验 Release APK 签名（仅标签发布）→ 上传 APK 产物 → 发布 GitHub Release（仅标签发布）。
- 修改工作流触发条件后同步更新项目文档中的 CI 说明，并检查 YAML 缩进与重复键。

## 收尾检查清单

1. `:app:testDebugUnitTest`、`:app:lintDebug`、Debug/AndroidTest/Release 构建全部通过。
2. 真机测试结果与设备限制已确认；临时账号、测试数据、临时会话、临时 keystore 已清理。
3. 后端/前端基线测试（若仓库包含）通过。
4. 不包含敏感信息与构建产物，工作区干净。
5. 使用中文提交信息提交到约定的开发分支（默认 `dev`），除非明确要求不要 push。
