# 月姬 · 重制版（全年龄本地离线版） / Tsukihime Remaster (All-Ages Edition)

> 2000 原版剧情 × 2021 风格高清重制视觉 × 日文角色语音 × 四套原声配乐 × 双语振假名学习模式  
> **全年龄合规本地离线版 · 免费开源 · 与原在线站存档 100% 无损互通**

---

## 说明与公告

为遵守社区文本校订者意愿并规避公开网页托管带来的版权与传播风险，原在线托管站已停止公开游玩，项目正式迁移至本 GitHub 仓库，以**全年龄本地离线版**形式供同好自行下载学习与体验。

- **全年龄版本**：已从脚本、画廊、流程图缩略图、双语数据与语音包中完整移除全部 R18 成人内容；五条主线、分支选项、隐藏要素与原存档推进完全不受影响。
- **100% 离线运行**：离线整合包内置全部高清视觉资源、日文语音、四套 BGM 与音效，解压后本地一键启动，无需任何外部网络请求。
- **存档 100% 无损互通**：支持直接导入原在线站导出的 `.thfull` / `.thweb` 存档（包含全部存档位、已读剧情、结局收集，以及画风/双语/语音/流程图偏好设置）。
- **持续维护与优化**：即使转为本地离线版，本项目仍会继续迭代优化体验、修复 Bug 并跟进后续文本与功能改进。遇到任何问题、错别字或功能建议，欢迎随时到 **[GitHub Issues](https://github.com/heruixii/tsukihime-remake-web-all-ages/issues)** 反馈！

---

## 一键下载与游玩（推荐普通玩家）

1. 前往本仓库右侧的 **[Releases 页面](https://github.com/heruixii/tsukihime-remake-web-all-ages/releases)**，下载最新版本的 **`Tsukihime-Remaster-AllAges-v1.9.5-Portable.zip`**（完整离线整合包，含全部画面/语音/配乐）。
   - 若你已下载过 `v1.9.4` 整合包，无需重下 1.3 GB：直接下载同页面仅 **~1.4 MB** 的 **`Tsukihime-Remaster-AllAges-v1.9.5-MobilePerf-Patch.zip`** 覆盖解压到原游戏目录即可秒升！
2. 将压缩包**完整解压**到任意本地文件夹（不要在压缩软件内直接运行）。
3. 启动本地服务：
   - **Windows**：直接双击 **`双击启动游戏.bat`**（纯系统内置 PowerShell 实现，已兼容 **Windows 7 / 8 / 10 / 11**，无需安装 Python 或 Node.js；Win7 用户请用 Chrome 109 / Edge 109 / Firefox 115 ESR / Supermium 打开）
   - **macOS / Linux**：运行 **`./start_mac_linux.command`**（需要系统自带 `python3`）
4. 浏览器将自动打开 **`http://127.0.0.1:18888/`**，即可全屏离线游玩。

> **为什么固定使用 `18888` 端口？**  
> 浏览器将 `localStorage` 本地存档绑定在域名与端口下。固定绑定 `127.0.0.1:18888` 可确保你每次重启电脑后再打开游戏，本地存档都不会丢失。

### 支持平台与手机端流畅游玩指南（v1.9.5 专项优化）

- **电脑端（主力推荐，开箱即用）**：完整支持 **Windows / macOS / Linux**，解压后双击对应启动脚本即可离线畅玩。
- **手机 / 平板端（iOS / iPadOS / Android 两种畅玩方式）**：
  - **方式 A（推荐 · 局域网零占用直连）**：Windows 电脑双击 **`手机局域网游玩.bat`**（或 macOS/Linux 运行 `python3 server/local_server.py --lan --no-open`），手机连同一 Wi-Fi 用 Safari / Chrome 访问终端显示的 `http://192.168.x.x:18888/` 即可零存储占用丝滑游玩！
  - **方式 B（纯手机离线）**：
    - **iOS / iPadOS**：务必使用 App Store 免费的原生 ARM64 终端 **[a-Shell](https://apps.apple.com/app/a-shell/id1473805438)**（⚠️ **请勿使用 iSH**，iSH 为 32 位 x86 软模拟环境，磁盘/网络慢 20~50 倍！），在解压目录执行 `python3 server/local_server.py --no-open`，再用 Safari 打开 `http://127.0.0.1:18888/`。
    - **Android**：在 **Termux** 中安装 `python` 后解压整合包，执行 `python server/local_server.py --no-open`，再用 Chrome / Edge 访问 `http://127.0.0.1:18888/`。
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

## 主要特性（Remaster v1.9.5 All-Ages）

- **v1.9.5 手机端（iOS + Android）丝滑性能专项优化**：
  - **常驻后台 Web Worker 离屏 Opus 解码**：iOS / iPadOS / macOS Safari 语音解码从主线程彻底迁至常驻经典 IIFE Web Worker（WASM 仅初始化一次 + 零泄漏 C 级重置 + 代际优先级队列），点击推进零卡顿，预解码命中直接 **0 ms** 瞬播。
  - **移动端内存与 GPU 深度减负**：图片 LRU / 并发预载 / BGM 零拷贝解码 / 音效延迟错峰预热 + 触摸设备禁用全屏 `backdrop-filter` 高斯模糊回读，彻底消除 iOS Safari 内存闪退（Jetsam）与切屏后音频无声问题。
  - **本地服务器 HTTP/1.1 Keep-Alive + Gzip + 局域网直连**：`local_server.py` 与 Win7-11 `local_server.ps1` 全面升级为 HTTP/1.1 长连接 + `TCP_NODELAY` + `ETag/304` + 永久不可变缓存 + 文本 Gzip 压缩 + 一键 `--lan` Wi-Fi 手机直连。
- **v1.9.4 语音定向精洗 + Win7 兼容升级**：采用全 10 角色微调 **GPT-SoVITS v2ProPlus (FP32)** 对全作 AI 语音定向精洗升级 1,418 条（高频 CFM 齿音/电音直降 55.8%、静音底噪再降 13.5 dB，官方 2,825 条 Switch 原配 0 改动）；同步修复 Windows 7 PowerShell 2.0 启动器黑窗闪退问题。
- **高清 16:9 视觉重制 + 一键经典切换**：支持 2021 风格重制立绘/背景/事件 CG 与 2000 原版画风随时切换。
- **全年龄日文角色语音**：覆盖全作 375 幕非 R18 剧情（9,508 条角色语音切片），支持后台预解码零延迟播放、连播与志贵语音独立开关。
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

### Android APK

在 Windows 安装 Android SDK Platform 36、Build Tools 36.1.0、JDK 17 或更新版本，并在仓库根目录运行 `npm ci` 和 `./android/build-apk.ps1`。脚本默认查找 Android Studio 自带的 JDK 和默认位置的 SDK，也可用 `-JavaHome` 和 `-AndroidSdk` 指定路径。生成的调试签名 APK 位于 `android/build/tsukiweb-all-ages.apk`，可安装到 Android 7.0 或更新的设备。

点 App 图标后会直接用内置 WebView 打开游戏。首次启动时可选择 Releases 的离线整合包 ZIP 导入影音，也可用系统返回键回到 App 菜单后补导。导入会将资源解压到 App 内部存储，请预留解压所需空间。旧浏览器存档可先导出 `.thfull`，再在 App 的「环境设置 → 进阶设置 → 导入数据」中导入。

若要生成安装后即可播放影音的 APK，运行 `./android/build-apk.ps1 -PortableZip "离线整合包-Portable.zip"`。生成文件为 `android/build/tsukiweb-all-ages-offline.apk`。

---

## 致谢与版权声明

- **原作版权**：《月姬》原作及角色、剧本、音乐版权归 **TYPE-MOON** 所有，请支持官方正版《月姬 -A piece of blue glass moon-》。
- **开源引擎**：基于开源项目 [tsukiweb-public](https://github.com/requinDr/tsukiweb-public)（MIT License）二次开发。
- **中文文本致谢**：月姬野人汉化组、假面骑士、朱月临时汉化组。
- **重制版制作**：ALTIRKIE。
- **非营利声明**：本项目仅供个人技术学习与同人交流，永久免费，**严禁用于任何商业用途、收费分发或倒卖**。如有任何版权或权益问题，请联系作者第一时间处理。
