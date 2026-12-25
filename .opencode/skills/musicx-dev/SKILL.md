---
name: MusicX Project Development
description: MusicX（Go + React/TypeScript + SQLite + Docker 自托管音乐库）的完整项目上下文、硬性约束、测试构建命令、线上部署/验证/清理流程，以及可复用的 SSH、临时登录会话、数据库检查与 Chrome CDP 截图/回归脚本。
---

# MusicX 项目开发与运维

## 何时使用本技能

在本仓库进行任何功能/修复/优化（Web、后端或运维），或需要操作已通过 `local.env` 配置的线上实例时，先加载本技能。主机、端口、目录、凭据、个人工具路径等环境信息只放在本地 `local.env`（已忽略，绝不提交）；模板见 `local.env.example`，文档和脚本中只使用 `MX_*` 变量或占位符。

## 关键约束（必须遵守）

- **音乐文件只读**：扫描/播放/转码绝不修改或删除用户音乐文件；删除媒体库只删除 DB 索引。
- **技术栈**：Go 后端 + React/TS/Vite/Tailwind + SQLite（WAL、单写连接 + 读连接池、FTS5）+ 单容器 Docker（FFmpeg）。
- **播放规则**：原生格式（MP3/FLAC/M4A/OGG/WAV）Range/206；非原生格式（APE/WMA/DSF/DTS 等）FFmpeg 实时转码 MP3/AAC；转码缓存只对非原生格式产生。
- **多用户隔离**：`admin` / `user`；所有列表、搜索、专辑/歌手、封面、歌词、流、转码、进度、收藏、历史按可见媒体库过滤，越权统一 `404 not_found`；歌单私有；媒体库公开标志 `grant_all_users=true` 表示所有普通用户（含之后新建用户）无需单独授权即可见，否则按 `library_users` 显式授权。
- **分支约定**：日常 Web/后端开发在 `dev` 分支提交；`main` 仅作为稳定/发布基线，除非用户明确要求发布，不要直接向 `main` 提交。Android 客户端开发、测试与发布使用 `android-client-dev` 技能（Android 开发也使用 `dev`，发布时再合并到 `main`/打标签）。
- **迭代收尾**：后端 `go test -count=1 ./...` 通过、前端 `npm run build` 通过、在 `dev` 分支提交（中文 commit message）、工作区干净、最终回复中文。
- **不提交**：`web/dist`、数据库、日志、`.env`、`local.env`、`runtime/`、真实凭据，以及真实主机/IP/账号/个人目录等环境信息（`.gitignore` 已忽略 skill 的本地配置与运行态目录）。

## 常用命令

详细环境与命令见 `references/live-deploy-and-test.md` 和 `references/project-context.md`。首次使用请将 `local.env.example` 复制为 `local.env` 并填写真实值（不要提交）。

```powershell
# 将本地 local.env 加载到当前 PowerShell 会话（可选；脚本自身会自动读取）
Get-Content .opencode\skills\musicx-dev\local.env | ForEach-Object {
  if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') { Set-Item "Env:$($Matches[1])" $Matches[2].Trim().Trim('"').Trim("'") }
}

# 后端测试（在 backend 目录；FFmpeg/Go 路径可用 local.env 中的 MX_* 覆盖）
$env:GOTOOLCHAIN='local'; $env:GOPROXY='https://goproxy.cn,direct'; $env:GOSUMDB='sum.golang.google.cn'
$env:MUSICX_TEST_FFMPEG=$env:MX_FFMPEG; $env:MUSICX_TEST_FFPROBE=$env:MX_FFPROBE
Set-Location backend; & $env:MX_GO test -count=1 ./...; & $env:MX_GO fmt ./...

# 前端构建（PowerShell 执行策略阻止 npm 时用 npm.cmd 或 cmd /c npm）
Set-Location ../web; npm run build
```

## 线上部署与验证工具

所有脚本位于 `scripts/`，自动读取 `local.env`（可用 `local.env.example` 重建配置；缺少必需 `MX_*` 时会报错提示）。截图、token、下载的 DB 等只写入 `runtime/`（已忽略）。

```powershell
$PY = (Get-Content .opencode\skills\musicx-dev\local.env | Select-String '^MX_PYTHON=').ToString().Split('=',2)[1]
$S  = '.opencode\skills\musicx-dev\scripts'

# 1) 一键部署（先通过本地测试/构建）
& $PY "$S\deploy_live.py"

# 2) 创建临时线上管理员会话（token → runtime/live_token.txt，UA=readme-shots）
& $PY "$S\open_live_session.py"

# 3) API / DB / 扫描检查
& $PY "$S\live_admin.py"
& $env:MX_NODE "$S\live_smoke.mjs"
& $PY "$S\pull_db.py"
& $PY "$S\verify_db.py"
& $PY "$S\wait_scan.py" [library_id] [start]

# 4) 浏览器 CDP 回归 / 截图
& $env:MX_NODE "$S\verify_ui_regression.mjs"
& $env:MX_NODE "$S\verify_iter_features.mjs"
& $env:MX_NODE "$S\verify_persist_public.mjs"
& $env:MX_NODE "$S\capture_shots.mjs"

# 5) 清理临时会话/测试用户（*前缀 会按 LIKE 删除测试用户）并删除本地 token
& $PY "$S\close_live_session.py" '*tmp'
```

**测试后必须恢复线上**：临时用户/歌单/媒体库公开开关都要清理；不要动线上真实用户或真实歌单。账号/会话/敏感操作只能通过临时会话脚本进行，完成后 `close_live_session.py`。

## 参考资料

- `references/project-context.md`：项目核心上下文、功能清单、数据模型/迁移、关键文件、提交历史、已知坑。
- `references/live-deploy-and-test.md`：完整部署步骤、API/DB/UI 验证流程、Chrome CDP 模板、收尾清单。
- `references/tools-inventory.md`：skill 脚本说明与通用脚本模式。

## 常见坑

- PowerShell 中文输出易乱码、`python -c` 引号易出错：写成临时 `.py` 文件并设置 `$env:PYTHONIOENCODING='utf-8'` / `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8`。
- 无 Playwright：浏览器自动化使用 Chrome headless + CDP（`--remote-debugging-port`），参考 `scripts/verify_*.mjs`。
- 队列面板是第二个 `<aside>`（侧边栏 `<aside>` 在前），DOM 查询用内部按钮 `aria-label` 定位而不是 `document.querySelector('aside')`。
- 沉浸播放页 `z-[90]`，全局 Modal `z-[95]`；退出登录用 `usePlayer.getState().suspend()`（不可用 `stopAndClear`，否则会清掉队列快照）。
- 修改探测提取逻辑时必须提升 `probeVersion`；改 DB schema 必须新增迁移并同步 `docs/database.md`。
