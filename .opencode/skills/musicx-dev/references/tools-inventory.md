# 工具脚本清单（已整理到 skill/scripts）

> 除特别标注外，Python 脚本用 `MX_PYTHON`（例如 `D:\soft\soft_64\uv-0.12.2\bin\python.exe`）运行，JS 脚本用 `MX_NODE`（`D:\soft\soft_64\nodejs\node.exe`）运行；所有脚本自动加载 skill 根目录 `local.env`。

| 脚本 | 作用 |
| --- | --- |
| `skill_env.py` / `skill_env.mjs` | 读取 `local.env`，提供主机、路径、token、工具路径、runtime 目录常量；Python 版把 `runtime/pylib` 加入 `sys.path`（paramiko 等依赖）。 |
| `deploy_live.py` | 一键上传源码 + 上传 rebuild.sh + 远程构建/重建容器。 |
| `upload_src.py` | 打包仓库源码（排除 `.opencode`/本地.env/构建产物/数据）并通过 SFTP+tar 同步到线上目录。 |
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
| `verify_iter_features.mjs` | 回归验证：沉浸播放内加歌单 + 已添加状态 + 歌单顺序不变、队列定位悬浮按钮、管理员头像上传、媒体库普通用户可见开关。会创建临时歌单/用户 `tmpitest`，运行后必须清理。 |
| `verify_persist_public.mjs` | 回归验证：播放队列刷新/重新登录恢复、普通用户公开媒体库（含后续新建用户）、管理员 UI 开关/文案/用户卡片。会创建 `tmpview*`/`tmpfut*` 用户并切换公开开关，运行后必须清理。 |

## 原临时目录中的一次性工具（已在 skill 中保留常用部分）

来源临时目录：`C:\Users\ll\AppData\Local\Temp\opencode`。其中还包含大量一次性探测脚本（`inspect_*.py`、`probe*.sh`、`lyrics_*`、`verify_db2.py`、`live_transcode_probe.mjs`、`live_cache_probe.mjs`、`make_light_script.py`、`capture_light.mjs`、`verify_db.py` 等）。它们的作用主要是：

- `inspect_formats.py` / `inspect_live.py` / `inspect_tag_encodings.py`：检查线上曲目格式、标签原始编码与映射。
- `live_transcode_probe.mjs` / `live_cache_probe.mjs`：实测线上 APE 转码缓存 miss→hit、Range 206、缓存统计。
- `pull_db.py` / `verify_db.py` / `verify_db2.py`：标签乱码修复验证（probe_version=5、孤立实体、Levater 歌词 `colères` 修复、NBSP 合法文本）。
- `capture_light.mjs` / `make_light_script.py`：浅色主题截图验证。
- `check_db.py` / `query_db.py` / `q1.py` / `wait_scan.sh` / `live_verify.py` / `live_check.sh`：零散 DB/线上检查脚本。
- `tools/`：临时 Go 工具链、ffmpeg/ffprobe 二进制与 test fixtures；`pylib/` 是 paramiko 依赖（已复制到 skill `runtime/pylib`，忽略提交）。

如果其他会话需要上述一次性脚本的具体实现，优先参考本 skill 的 references 与通用脚本模式；不要从线上或真实用户数据复制敏感内容。
