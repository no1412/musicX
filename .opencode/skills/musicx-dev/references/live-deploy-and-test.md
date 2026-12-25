# 线上部署、验证与临时工具指南

所有命令默认从仓库根目录运行，使用 skill 的 `scripts/`；脚本会自动读取 `local.env`（真实凭据只在本地，不提交）。

## 1. 本地测试与构建

```powershell
# 后端测试（在 backend 目录；FFmpeg/Go 路径可由 local.env 的 MX_* 指定）
$env:GOTOOLCHAIN='local'
$env:GOPROXY='https://goproxy.cn,direct'
$env:GOSUMDB='sum.golang.google.cn'
$env:MUSICX_TEST_FFMPEG=$env:MX_FFMPEG   # 指向可用的 ffmpeg/ffprobe；未配置时确保其在 PATH 中
$env:MUSICX_TEST_FFPROBE=$env:MX_FFPROBE
go test -count=1 ./...
go fmt ./...

# 前端（在 web 目录；PowerShell 执行策略阻止 npm 时用 npm.cmd 或 cmd /c npm）
npm run build
```

工具路径/命令以 `local.env` 为准：`MX_GO`、`MX_GOROOT`、`MX_FFMPEG`、`MX_FFPROBE`、`MX_NPM`、`MX_PYTHON` 等；示例配置见 `local.env.example`。加载方式见 `SKILL.md` 的 PowerShell 片段。

## 2. 部署到线上

```powershell
# 推荐：一条命令（先确保本地 test/build 均通过）
# 用本地配置的 Python（MX_PYTHON）或 python/python3 执行
& $PY '.opencode\skills\musicx-dev\scripts\deploy_live.py'

# 等价手动步骤：
& $PY scripts/upload_src.py
& $PY scripts/remote_put.py scripts/rebuild.sh /tmp/rebuild.sh
& $PY scripts/remote_run.py "sh /tmp/rebuild.sh"
```

- `upload_src.py` 会排除 `.git`、`node_modules`、`web/dist`、数据目录、`.opencode`（含 local.env），不会泄露本地凭据。
- 部署前需在 `local.env` 配置 `MX_HOST`、`MX_SSH_USER`、`MX_SSH_PASS`、`MX_REMOTE_DIR` 等变量；未配置时脚本会报错提示，不要把真实值写进仓库文件。
- `rebuild.sh` 在线上执行 `docker compose build` + `up -d --force-recreate` + 本地 curl 检查；sudo 密码由 `remote_run.py` 从 `local.env` 通过环境变量导出，不写进脚本文件。应用监听端口可由 `MX_APP_PORT` 覆盖（默认 8008）。
- 部署后确认 `/api/v1/health`、`/api/v1/auth/status`、静态资源、SPA 路由返回 200。

## 3. 创建/关闭临时线上管理员会话

```powershell
# 创建临时 session（UA=readme-shots，1 小时有效），token 写入 runtime/live_token.txt
& $PY scripts/open_live_session.py

# API 请求（带 cookie + X-Requested-With）
& $PY scripts/live_admin.py
# 或 Python：import sys; sys.path.insert(0, r'...\scripts'); import live_admin; live_admin.req(...)

# 清理临时会话（可同时传入临时用户名或 *前缀 清理测试用户），并删除本地 token
& $PY scripts/close_live_session.py '*tmp'
```

## 4. 数据库/扫描/缓存检查

```powershell
& $PY scripts/pull_db.py      # 下载线上 music.db / -wal / -shm 到 runtime/musicx-live/
& $PY scripts/verify_db.py    # migrations / probe_versions / tracks / 乱码检测 / 孤立实体 / users / libraries / playlists

& $PY scripts/wait_scan.py [library_id] [start]   # 轮询最新扫描或启动指定库扫描
```

媒体库 ID 不固定，请先通过 `live_admin.py` 或 `GET /api/v1/admin/libraries` 查询当前环境中的实际库名和 ID，再传给 `wait_scan.py` 等脚本。

## 5. API 冒烟与浏览器 UI 验证

```powershell
# API 冒烟（需要先 open_live_session.py）
node .opencode\skills\musicx-dev\scripts\live_smoke.mjs

# Chrome CDP 回归脚本（使用 runtime/live_token.txt；截图/输出写入 runtime/）
node .opencode\skills\musicx-dev\scripts\verify_ui_regression.mjs
node .opencode\skills\musicx-dev\scripts\verify_iter_features.mjs
node .opencode\skills\musicx-dev\scripts\verify_persist_public.mjs

# 重新生成 README 截图（输出到 docs/screenshots/）
node .opencode\skills\musicx-dev\scripts\capture_shots.mjs
```

注意：
- `verify_iter_features.mjs`、`verify_persist_public.mjs` 会创建临时歌单/用户/切换媒体库公开开关；运行后必须检查输出末尾 `TEMP_USERS` / `TEMP_USER_IDS`，用 `close_live_session.py` 指定用户名或 `*前缀` 清理，并确认 `libraries.grant_all_users` 恢复为测试前状态、歌单数量恢复。
- 媒体库选择不写死：`verify_iter_features.mjs` 默认选一个非公开库（可用 `MX_VERIFY_LIBRARY` 指定名称或 ID），`verify_persist_public.mjs` 默认取前两个库（可用 `MX_VERIFY_LIBRARY_A` / `MX_VERIFY_LIBRARY_B` 指定名称或 ID）。
- 这些脚本需要可用的 Chrome（路径由 `MX_CHROME` 指定，未配置时使用 PATH 中的 `chrome`）；默认无头浏览器配置目录都在 runtime/ 下，不会污染仓库。
- 任何临时测试用户/歌单/公开开关变更都要在结束前恢复；不要动线上真实用户或非自己创建的账号。

## 6. 浏览器 CDP 调试模板

仓库无 Playwright，使用 Node 内置 `WebSocket` + Chrome DevTools Protocol：
- 启动 Chrome：`--headless=new --remote-debugging-port=9333 --remote-allow-origins=* --user-data-dir=<runtime profile> --window-size=1440,900 about:blank`
- 轮询 `http://127.0.0.1:<port>/json/list` 拿 `webSocketDebuggerUrl`。
- `Page.enable` / `Runtime.enable` / `Network.enable` / `Emulation.setDeviceMetricsOverride` / `Network.setCookie(name='musicx_session', value=TOKEN, url=BASE, httpOnly=true, sameSite='Lax')`。
- 用 `Runtime.evaluate` + `waitFor` 等待 React 渲染；`Page.captureScreenshot` 截图；`Input.dispatchMouseEvent` 测试 hover；`DOM.setFileInputFiles` 测试头像上传。
- 注意：`Modal` 是 portal，`role="dialog"`；队列面板是第二个 `<aside>`（侧边栏是第一个 `<aside>`），查询时按内部按钮/aria-label 定位。
- 测试登录流程可先通过 admin API 创建临时普通用户，再用登录页输入框（placeholder `输入用户名` / `输入密码`）登录，结束后清理该用户及其会话。

## 7. 每次迭代收尾清单

1. `go test -count=1 ./...` 与 `npm run build` 通过，`gofmt` 检查。
2. 线上部署并做至少一次真实 API/UI 验证（涉及敏感数据操作时 cleanup）。
3. 清理临时 session、临时用户/歌单/公开开关，删除 `/tmp` 远程脚本（`close_live_session.py` 会清理清理脚本本身）。
4. 更新 README / docs/database.md / 截图（如有行为/UI/迁移变更）。
5. `git add -A && git commit -m "中文说明"` 在 `dev`，确认 `git status --short` 为空（仅在发布时按发布流程处理 `main`/标签）。
