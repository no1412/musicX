# 工具脚本清单（已整理到 skill/scripts）

> Python 脚本可用 `MX_PYTHON`（默认 `python`/当前解释器）运行，JS 脚本可用 `MX_NODE`（默认 `node`）运行；这些路径都在本地 `local.env` 或环境变量中配置。所有脚本自动加载 skill 根目录 `local.env`，必需配置缺失时会给出提示。

| 脚本 | 作用 |
| --- | --- |
| `skill_env.py` / `skill_env.mjs` | 读取 `local.env`，提供主机、路径、token、工具路径、runtime 目录常量；Python 版把 `runtime/pylib` 加入 `sys.path`（paramiko 等依赖）。 |
| `deploy_live.py` | 一键上传源码 + 上传 rebuild.sh + 远程构建/重建容器。 |
| `upload_src.py` | 打包仓库源码（排除 `.agents`/`.opencode`/本地.env/构建产物/数据）并通过 SFTP+tar 同步到线上目录。 |
| `remote_put.py` | SFTP 上传单文件到线上。 |
| `remote_run.py` | SSH 执行远程命令；自动导出 `MX_REMOTE_DIR`/`MX_REMOTE_DB`/`MX_SUDO_PASS`。 |
| `rebuild.sh` | 在线上用 Docker 构建并强制重建 musicx 容器，做基本 HTTP 检查；sudo 密码来自 `MX_SUDO_PASS`。 |
| `open_live_session.py` | 上传并运行 `create_live_session.py`，把临时 admin token 写入 `runtime/live_token.txt`。 |
| `create_live_session.py` | 线上脚本：向 sessions 表插入 UA=`readme-shots` 的临时 admin 会话（1h），输出 token。 |
| `close_live_session.py` | 上传并运行 `cleanup_live_session.py`，可按用户名/`*前缀` 清理临时测试用户并删除临时会话，之后删除本地 token。 |
| `cleanup_live_session.py` | 线上脚本：清理 `readme-shots` 会话及指定的测试用户（级联相关数据）、打印用户/媒体库/歌单/迁移摘要。 |
| `live_admin.py` | 使用本地 token 调线上 `/api/v1` 的小工具（自动带 Cookie 与 `X-Requested-With: MusicX`）。 |
| `pull_db.py` | 通过 SFTP 拉取线上 `music.db`、`-wal`、`-shm` 到 `runtime/musicx-live/`。 |
| `verify_db.py` | 对下载的 DB 做健康检查：迁移、probe_version、曲目数、乱码 suspicious、孤立专辑/歌手、用户/媒体库/歌单。 |
| `wait_scan.py` | 轮询最新扫描任务状态；`wait_scan.py <library_id> start` 可先触发扫描。 |
| `live_smoke.mjs` | 线上 API 冒烟（/me、排行分页鉴权、无 cookie 401、头像校验、admin libraries/scans/users、SPA 路由）。 |
| `capture_shots.mjs` | 无头 Chrome 截取 README 6 张截图到 `docs/screenshots/`（首页/排行/歌手/设置/媒体库/用户）。 |
| `verify_ui_regression.mjs` | 回归验证：沉浸播放鼠标自动隐藏/移动恢复、浅色主题歌曲行 hover。 |
| `verify_iter_features.mjs` | 回归验证：沉浸播放内加歌单 + 已添加状态 + 歌单顺序不变、队列定位悬浮按钮、管理员头像上传、媒体库普通用户可见开关。默认选一个非公开库（可用 `MX_VERIFY_LIBRARY` 指定名称/ID），会创建临时歌单/用户 `tmpitest`，运行后必须清理。 |
| `verify_persist_public.mjs` | 回归验证：播放队列刷新/重新登录恢复、普通用户公开媒体库（含后续新建用户）、管理员 UI 开关/文案/用户卡片。默认取前两个库（可用 `MX_VERIFY_LIBRARY_A` / `MX_VERIFY_LIBRARY_B` 指定），会创建 `tmpview*`/`tmpfut*` 用户并切换公开开关，运行后必须清理。 |

## 一次性探测脚本

未纳入版本管理的一次性探测脚本（格式/标签编码检查、转码缓存探测、DB 查询等）需要时可按上述通用脚本模式临时编写，放到 `runtime/` 或本机临时目录。不要从线上或真实用户数据复制敏感内容到仓库或回复中。
