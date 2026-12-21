# 月姬 · 重制版（全年龄本地离线版） / Tsukihime Remaster (All-Ages Edition)

> 2000 原版《月姬》五线全剧情 × 2021 风格高清重制视觉 × 日文角色语音 × 四套原声配乐 × 双语振假名学习模式  
> **全年龄合规本地离线版 · 免费开源 · 与原在线站存档 100% 无损互通**

> [!IMPORTANT]
> **项目定位说明（避免与 2021 官方《月姬 R》混淆）**
>
> - **本项目是「2000 年同人原版《月姬》」的免费高清美术 + 语音翻新补完**，完整保留 2000 老《月姬》全部五条路线原剧本与传统 2D 静图视觉小说演出（一字未删）——核心亮点在于方便重温老版完整五线，尤其是官方至今尚未推出的**里线（远野秋叶线、翡翠线、琥珀线）**及老版独有的尼禄剧情。
> - **本项目并非 2021 年 TYPE-MOON 官方商业主机版《月姬 -A piece of blue glass moon-》（月姬 R）的移植版或阉割版**：像开局七夜家灭门演出、坐地铁窗景视差浮动、满草地死线动态对比、商业级镜头推拉缩放、医生/护士等全路人配音，均属于 2021 官方商业新作重写剧本与专用动态引擎效果；2000 老《月姬》原作本身并无这些桥段与动效（原作全作无配音），并非本项目“砍掉”所致。
> - **表线体验强烈建议支持官方正版**：若想感受顶级商业电影级视听与动态演出，请支持官方正版《月姬 -A piece of blue glass moon-》。

---

## 说明与公告

为遵守社区文本校订者意愿并规避公开网页托管带来的版权与传播风险，原在线托管站已停止公开游玩，项目正式迁移至本 GitHub 仓库，以**全年龄本地离线版**形式供同好自行下载学习与体验。

- **全年龄版本**：已从脚本、画廊、流程图缩略图、双语数据与语音包中完整移除全部 R18 成人内容；五条主线、分支选项、隐藏要素与原存档推进完全不受影响。
- **100% 离线运行**：离线整合包内置全部高清视觉资源、日文语音、四套 BGM 与音效，解压后本地一键启动，无需任何外部网络请求。
- **存档 100% 无损互通**：支持直接导入原在线站导出的 `.thfull` / `.thweb` 存档（包含全部存档位、已读剧情、结局收集，以及画风/双语/语音/流程图偏好设置）。
- **持续维护与优化**：即使转为本地离线版，本项目仍会继续迭代优化体验、修复 Bug 并跟进后续文本与功能改进。遇到任何问题、错别字或功能建议，欢迎随时到 **[GitHub Issues](https://github.com/heruixii/tsukihime-remake-web-all-ages/issues)** 反馈！

---

## 一键下载与游玩（推荐普通玩家）

1. 前往本仓库右侧的 **[Releases 页面](https://github.com/heruixii/tsukihime-remake-web-all-ages/releases)**，下载最新版本的 **`Tsukihime-Remaster-AllAges-v1.9.10-Portable.zip`**（完整离线整合包，含全部画面/语音/配乐）。
   - 若你已下载过 `v1.9.4`–`v1.9.9` 整合包，无需重下 1.3 GB：直接下载同页面仅 **~6 MB** 的 **`Tsukihime-Remaster-AllAges-v1.9.10-Update-Patch.zip`** 覆盖解压到原游戏目录即可秒升（内含 v1.9.5–v1.9.10 全部引擎、服务器、字体支持与 `s081` 精洗语音）！
   - ⚠️ **首次下载必看**：请务必下载 **1.3 GB 的 `Portable.zip` 完整包**（不要单独下载几 MB 的补丁包，也不要点仓库绿色按钮 `Code → Download ZIP` 源码包，否则缺少 1.3 GB 图片与语音资源）。
2. 将压缩包**完整解压**到任意本地文件夹（不要在压缩软件内直接运行）。
3. 启动本地服务：
   - **Windows**：直接双击 **`双击启动游戏.bat`**（纯系统内置 PowerShell 实现，已兼容 **Windows 7 / 8 / 10 / 11**，无需安装 Python 或 Node.js；Win7 用户请用 Chrome 109 / Edge 109 / Firefox 115 ESR / Supermium 打开）
   - **macOS / Linux**：运行 **`./start_mac_linux.command`**（需要系统自带 `python3`）
4. 浏览器将自动打开 **`http://127.0.0.1:18888/`**，即可全屏离线游玩。

> **v1.9.6 本地磁盘永久自动存档（彻底告别手机端重开丢档！）**  
> 本启动器内置 `/api/local-save` 本地磁盘同步，所有存档、已读进度、画廊与偏好会自动原子写入游戏目录下的 **`saves/tsukihime_autosave.thfull`**（含 `.bak` 损坏自愈备份）。手机端即使被杀后台、清缓存、无痕模式、更换局域网 IP/端口或切换 Safari/桌面图标，下次打开都会自动恢复全部存档！

### 支持平台与手机端流畅游玩指南（v1.9.5 专项优化）

- **电脑端（主力推荐，开箱即用）**：完整支持 **Windows / macOS / Linux**，解压后双击对应启动脚本即可离线畅玩。
- **手机 / 平板端（iOS / iPadOS / Android 两种畅玩方式）**：
  - **方式 A（推荐 · 局域网零占用直连）**：Windows 电脑双击 **`手机局域网游玩.bat`**（或 macOS/Linux 运行 `python3 server/local_server.py --lan --no-open`），手机连同一 Wi-Fi 用 Safari / Chrome 访问终端显示的 `http://192.168.x.x:18888/` 即可零存储占用丝滑游玩！
  - **方式 B（纯手机离线）**：
    - **iOS / iPadOS**：⚠️ **iPhone 单屏强烈推荐用方式 A（电脑局域网直连）**——iOS 切后台 10–30 秒会冻结 `a-Shell` 导致后续没图没语音；**iPad 本机离线**请使用原生 ARM64 终端 **[a-Shell](https://apps.apple.com/app/a-shell/id1473805438)**（勿用慢 20~50 倍的 iSH），执行 `python3 server/local_server.py --no-open` 并用 **iPadOS 分屏/侧拉**保持 a-Shell 在前台，另一侧用 Safari（iOS 14+）打开 `http://127.0.0.1:18888/`。
    - **Android 手机 / 平板**：在 **Termux** 中执行 `pkg install python`，**强烈建议将解压目录放到 Termux 内部目录 `~/tsukihime`**（避开慢 20 倍的 `/sdcard` FUSE 共享存储），运行 **`bash android_termux_start.sh`**（自动开启 `termux-wake-lock`）。⚠️ **荣耀 MagicOS / 华为 / 小米 / OPPO 平板**请务必在系统「电池 / 应用启动管理」允许 Termux 后台运行（或在通知栏点 `Acquire wakelock` / 平板分屏挂住 Termux），避免切去浏览器后系统冻结服务！再用 Chrome / Edge / 自带浏览器访问 `http://127.0.0.1:18888/`。
  - 提示：在手机浏览器中点击「添加到主屏幕」，可全屏沉浸游玩！

---

## 问题反馈与持续优化（Issues）

项目转为离线版后**仍会持续维护与改进**。如果你在游玩中遇到任何 Bug、语音/画面错位、平台兼容性问题，或者有新功能想法：

- 欢迎直接在 **[Issues 页面](https://github.com/heruixii/tsukihime-remake-web-all-ages/issues)** 提交反馈（建议附上操作系统、浏览器型号与复现步骤或截图）。
- 新版本离线整合包会持续发布在 **[Releases 页面](https://github.com/heruixii/tsukihime-remake-web-all-ages/releases)**，更新时只要仍通过 `127.0.0.1:18888` 启动，原有本地存档会自动沿用，也可随时导出 `.thfull` 备份。

---

## 原在线站老玩家存档迁移教程

即使原在线站已经关闭，原网址仍**永久保留了本地存档导出工具**（纯前端读取你浏览器自己的 `localStorage`，不上传任何数据）：

1. 使用你之前游玩在线站的浏览器访问 `https://tsukihime-remake.pages.dev`。
2. 点击页面上的 **「一键导出本地存档 (.thfull)」** 按钮，下载 `.thfull` 存档文件。
3. 解压并启动本仓库 Releases 中的离线整合包，在游戏内进入 **`环境设置 → 进阶设置 → 导入数据`**。
4. 选择刚导出的 `.thfull` 文件，即可无损恢复全部存档位、已读场景、画廊进度与个人设置。

---

## 主要特性（Remaster v1.9.10 All-Ages）

- **v1.9.10 多语言自定义字体 / WOFF2 字体分片、s081 爱尔奎特听感精修与源码构建修复**：
  - **多语言自定义字体与 WOFF2 分片托管（感谢社区贡献者 `@oxygenkun` / PR #9）**：支持在「环境设置 → 进阶设置 → 字体设置」分别为简中 / 繁中 / 日文 / 英文及双语次行字幕选择不同字体；Python / PowerShell / Vite 本地服务端均原生托管 `app/fonts/` 下的 `.woff2` 与 `unicode-range` 字体分片（完美解决 iOS 无法在浏览器安装本地字体的问题），并内置 `npm run fonts:build` 按游戏文本自动生成轻量分片子集。
  - **s081 爱尔奎特听感精修（修复 Issue #7）**：采用微调 **GPT-SoVITS v2ProPlus (FP32)** 对玩家反馈的 `s081` 爱尔奎特全部 `T1` 旧模型句进行定向精洗并通过 6 道声学/ASR 硬质检与人工实听核验，消除旧模型高频金属底噪与分句静音断层；同步为 `s081` 音频增加独立缓存版本戳确保增量补丁立即生效。
  - **源码自构建 `APP_VERSION` 兜底与旧存档防崩（感谢 `@Minor555` / PR #5）**：无 `.env` 直接从开源仓库执行 `npm run build` 时自动回退至 `package.json` 版本号，并加固 `updateSave()` 对缺失 `version` 字段的旧存档兼容。
- **v1.9.9 全链路深度排查 · iOS / 局域网 / 启动器防呆与底层加固**：
  - **iOS / 移动端音画恢复加固**：为 `OggOpusWorker` 增加单任务超时看门狗（彻底杜绝 Worker 挂起引发的永久队列死锁并自动降级主线程解码）；为 BGM/SE `decodeAudioData()` 增加超时保护；修复 `GraphicElement` 切后台失败后恢复周期的计数缺陷。
  - **智能离线诊断与全端启动防呆**：修复 `mediaHealth.ts` 相对路径失败漏报缺陷，自动区分「缺少 1.3 GB 离线包（误跑 1.4 MB 补丁/源码 ZIP/解压不全）」与「本地服务关闭或 iOS a-Shell / 安卓 Termux 切后台冻结」并弹出精准提示；全部启动器新增 `app/static/logic.txt` 与图片/语音目录完整性预检。
  - **免责声明穿透、非 HTTPS 局域网兼容与老 iOS 垫片**：点击免责声明后立即释放 `pointer-events` 并缩短淡出（杜绝急点「游戏开始」无响应）；修复局域网 `http://192.168.x.x` 下点击分享/复制崩溃；为 iOS 14–15.3 补充轻量 ES2022 垫片；离线模式禁用外部 Google Fonts 请求；为 IndexedDB 备份增加 `onblocked` 与超时保护。
  - **物理局域网 IP 精准识别与 Win 服务端提速**：双端服务器自动过滤 Clash/Mihomo TUN（`198.18.*`）、WSL、VMware、Hyper-V、Docker 虚拟网卡并输出所有物理局域网 IP；通过 `/api/ping` 准确区分 18888 端口归属；Windows 服务端启动时预置 `.NET ThreadPool.SetMinThreads(32)` 消除多连接 Keep-Alive 调度延迟；新增 iOS `a-Shell` 环境识别与分屏/局域网提示。
- **v1.9.8 学姐线 Day 5 志贵串音修复（玩家反馈热修）**：
  - 修复希耶尔线 Day 5「5／朱色残渣」放学后教室剧情（`s228` 第 7–10 页）中志贵 4 句台词误标为希耶尔女声播放的问题，移除误合成的 4 条女声切片并同步全作说话人清单与语音索引。
  - 升级语音索引缓存版本至 `?v=v19f`，确保旧离线包玩家覆盖 ~1.4 MB 增量补丁后立即刷新缓存生效；同时完成全作 357 幕 / 9,504 句语音索引结构排查，确认无其他同类志贵变女声漏网。
- **v1.9.7 安卓平板 / 荣耀·华为·小米防卡死与离线加载稳定性深度修复**：
  - **根治 5 分钟僵尸连接死锁与序章/后续 CG 无法加载**：修复图片预载超时未清空 `img.src` 导致占满浏览器 6 条 HTTP/1.1 连接引发长达 5 分钟加载卡死的底层缺陷；为可见 CG/背景新增 8 秒停滞看门狗 + 4 次自动重试 + 切回前台自动重载机制。
  - **根治剧情文本转场卡死与启动缓慢**：为场景剧本 `.txt`、分支逻辑 `logic.txt`（含序章后段转场）及启动语言包全面加入超时中止 + 4 次退避重试 + `logic.txt` 提前预热；新增「后续剧情加载中断」优雅恢复浮层，唤醒 Termux / a-Shell 后自动无损续载。
  - **修复安卓/荣耀浏览器语音只播前半段**：为 `AudioContext.resume()` 与 `decodeAudioData()` 加入超时防死锁保护，停止 `<audio>` 时主动 `removeAttribute("src") + load()` 及时释放安卓 MediaCodec 硬解槽位。
  - **双端本地服务器深度强化**：`local_server.py` 新增 Android Termux 自动 `termux-wake-lock`、24 MB 热点小文件内存 LRU 缓存（规避 `/sdcard` FUSE 慢盘）、`/api/ping` 探活与一键 `android_termux_start.sh`；Win7–11 `local_server.ps1` 新增纯 .NET 2.0 Gzip 压缩提速平板局域网直连；双端同步修复 RFC 9110 `304` 响应头兼容问题。
- **v1.9.6 本地磁盘永久自动存档（彻底根治手机端丢档）**：
  - **三层防丢持久化架构**：Python 与 Win7–11 PowerShell 服务端均新增原子 `/api/local-save` 接口，将全部存档位、已读剧情、CG、偏好设置与当前阅读页实时落盘至 `saves/tsukihime_autosave.thfull`（含 `.bak` 损坏自愈备份 + IndexedDB 镜像 + `localStorage`）。手机重开、清缓存、换浏览器、换局域网 IP/端口或无痕模式均自动无感恢复，电脑 ↔ 手机局域网游玩进度天然互通。
  - **存档细节与 iOS 导出修复**：修复标题页「继续阅读」按钮偶发异步竞态、修复空存档列表异常、修复 iOS Safari 手动导出 `.thfull` 过早释放 Blob URL 的问题，并在进阶设置中显示实时落盘同步状态。
- **v1.9.5 手机端（iOS + Android）丝滑性能专项优化**：
  - **常驻后台 Web Worker 离屏 Opus 解码**：iOS / iPadOS / macOS Safari 语音解码从主线程彻底迁至常驻经典 IIFE Web Worker（WASM 仅初始化一次 + 零泄漏 C 级重置 + 代际优先级队列），点击推进零卡顿，预解码命中直接 **0 ms** 瞬播。
  - **移动端内存与 GPU 深度减负**：图片 LRU / 并发预载 / BGM 零拷贝解码 / 音效延迟错峰预热 + 触摸设备禁用全屏 `backdrop-filter` 高斯模糊回读，彻底消除 iOS Safari 内存闪退（Jetsam）与切屏后音频无声问题。
  - **本地服务器 HTTP/1.1 Keep-Alive + Gzip + 局域网直连**：`local_server.py` 与 Win7-11 `local_server.ps1` 全面升级为 HTTP/1.1 长连接 + `TCP_NODELAY` + `ETag/304` + 永久不可变缓存 + 文本 Gzip 压缩 + 一键 `--lan` Wi-Fi 手机直连。
- **v1.9.4 语音定向精洗 + Win7 兼容升级**：采用全 10 角色微调 **GPT-SoVITS v2ProPlus (FP32)** 对全作 AI 语音定向精洗升级 1,418 条（高频 CFM 齿音/电音直降 55.8%、静音底噪再降 13.5 dB，官方 2,825 条 Switch 原配 0 改动）；同步修复 Windows 7 PowerShell 2.0 启动器黑窗闪退问题。
- **高清 16:9 视觉重制 + 一键经典切换**：支持 2021 风格重制立绘/背景/事件 CG 与 2000 原版画风随时切换。
- **全年龄日文角色语音**：覆盖全作 375 幕非 R18 剧情（9,504 条角色语音切片），支持后台预解码零延迟播放、连播与志贵语音独立开关。
- **四套经典原声自由切换**：支持月姬重制版 OST、月箱（Tsukibako）、原版 CD、Ever After 四套配乐随时切换。
- **双语对照与日语振假名学习模式**：内置简中 / 繁中 / 日文 / 英文四语切换，支持次行双语字幕、JLPT 分级振假名注音与双语选项。
- **流程图连续游玩模式**：支持「连续推进（保留路线旗标与好感）」与「单幕回放」双模式自由切换。

---

## 开发者自行从源码构建

本仓库包含完整的前端源码、全年龄精简四语剧本与本地启动器（大体积影音整合资源请从 Releases 获取）：

```bash
npm install
npm run build
```

构建产物位于 `dist/`，将 Releases 中的离线媒体目录（`remake-assets/`、`remake-config/`、`remake-voice/`、`bilingual/`、`static/jp/`）合并至 `dist/` 后，使用 `launchers/` 中的脚本指向该目录即可本地运行。

### 配置托管字体

将 `.woff2` 字体文件，或[分片子集](#为字体生成体积优化的分片子集)，放入下表对应的目录。可在「环境设置 → 进阶设置 → 字体设置」分别为各语言选择字体。

| 运行方式 | 字体目录 |
| --- | --- |
| 离线版启动器 | `app/fonts/` |
| Vite 开发或从源码构建 | `public/fonts/` |
| 构建后的 Vite 预览或本地启动器 | `dist/fonts/` |

#### 为字体生成体积优化的分片子集

以下命令会为 `app/fonts/` 下的 `xxx.woff2` 生成游戏简体中文需要的子集：

```sh
npm run fonts:build -- --font app/fonts/xxx.woff2 --lang zh --bilingual app/bilingual --out app/fonts/
```

子集的 `.font.json`、`.font.css` 和分片目录会和源字体并排存放。在源码目录运行 `npm run fonts:build -- --help` 可查看其他选项。

---

## 致谢与版权声明

- **原作版权**：《月姬》原作及角色、剧本、音乐版权归 **TYPE-MOON** 所有，请支持官方正版《月姬 -A piece of blue glass moon-》。
- **开源引擎**：基于开源项目 [tsukiweb-public](https://github.com/requinDr/tsukiweb-public)（MIT License）二次开发。
- **中文文本致谢**：月姬野人汉化组、假面骑士、朱月临时汉化组。
- **重制版制作**：ALTIRKIE。
- **非营利声明**：本项目仅供个人技术学习与同人交流，永久免费，**严禁用于任何商业用途、收费分发或倒卖**。如有任何版权或权益问题，请联系作者第一时间处理。
