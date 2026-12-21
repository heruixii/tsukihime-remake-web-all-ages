import { Dispatch, useState } from "react"
import { MdNewReleases } from "react-icons/md"
import { Button, Modal } from "@tsukiweb/common/ui-core"
import { audio } from "engine/audio"
import { settings } from "engine/settings"
import { useStrings } from "translation/lang"
import { APP_INFO } from "app/utils/constants"

const SEEN_KEY = "tsuki_changelog_seen_v1910"

function readSeen(): boolean {
	try {
		return typeof localStorage !== "undefined" && localStorage.getItem(SEEN_KEY) === "1"
	} catch {
		return true
	}
}

function markSeen(): void {
	try {
		if (typeof localStorage !== "undefined") {
			localStorage.setItem(SEEN_KEY, "1")
		}
	} catch {
		// ignore
	}
}

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">

const ChangelogButton = (props?: Props) => {
	const [show, setShow] = useState(false)
	const [seen, setSeen] = useState<boolean>(() => readSeen())
	const isZh = settings.language.startsWith("zh")

	const open = () => {
		if (!seen) {
			markSeen()
			setSeen(true)
		}
		setShow(true)
	}

	return (
		<>
			<button
				{...props}
				type="button"
				aria-label={isZh ? "查看更新公告 v1.9.10" : "View Changelog v1.9.10"}
				title={isZh ? "更新公告 v1.9.10" : "Changelog v1.9.10"}
				onClick={open}
			>
				<MdNewReleases aria-hidden />
				<span className="changelog-label">v1.9.10</span>
				{!seen && <span className="unread-dot" aria-hidden />}
			</button>
			<ChangelogModal show={show} setShow={setShow} />
		</>
	)
}

export default ChangelogButton

type ModalProps = {
	show: boolean
	setShow: Dispatch<boolean>
}

const ChangelogModal = ({ show, setShow }: ModalProps) => {
	const strings = useStrings()
	const isEn = settings.language === "en-mm"
	const isJp = settings.language === "jp"
	const isZh = !isEn && !isJp
	const hide = () => setShow(false)

	return (
		<Modal show={show} onRequestClose={hide} className="changelog-modale">
			<div className="modal-scroll-body">
				<div className="changelog-header">
					<div className="changelog-title">
						{isZh ? "月姬 · 重制版 更新公告" : isJp ? "月姫 · リマスター 更新情報" : "Tsukihime Remaster Updates"}
					</div>
					<span className="version-tag">{APP_INFO.REMASTER_VERSION}</span>
				</div>
				<div className="moon-rule" aria-hidden />

				<section className="release-block current">
					<div className="release-heading">
						<span className="release-badge">v1.9.10</span>
						<span className="release-sub">
							{isZh ? "多语言自定义字体 / WOFF2 分片、s081 爱尔奎特听感精修与源码构建修复" : "Per-Language Custom Fonts, s081 Arcueid Voice Refinement & Build Fixes"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>新增多语言自定义字体与 WOFF2 字体分片（感谢社区贡献者 @oxygenkun / PR #9）：</strong>支持在「环境设置 → 进阶设置 → 字体设置」为简中 / 繁中 / 日文 / 英文及双语次行字幕分别选择字体；本地服务端（Python / PowerShell / Vite）全面支持 <code>app/fonts/</code> 自定义 <code>.woff2</code> 与 <code>unicode-range</code> 分片托管（解决 iOS 浏览器无法安装本地字体的痛点），并提供 <code>npm run fonts:build</code> 按游戏用字自动切片工具。</li>
								<li><strong>精修 s081 爱尔奎特听感（修复 Issue #7）：</strong>针对玩家反馈的 <code>s081</code> 爱尔奎特长句电音底噪与停顿断层，使用微调 <strong>GPT-SoVITS v2ProPlus (FP32)</strong> 对该幕全部 <code>T1</code> 旧模型句进行定向精洗并通过 6 道声学/ASR 质检与实听核验；同步为 <code>s081</code> 音频增加独立缓存版本戳，覆盖轻量补丁即可立刻生效。</li>
								<li><strong>修复源码自构建 <code>APP_VERSION</code> 缺失与老存档兜底（感谢 @Minor555 / PR #5）：</strong>未配置 <code>.env</code> 直接从开源仓库执行 <code>npm run build</code> 时自动回退读取 <code>package.json</code> 版本号，避免新建存档版本缺失；同时在读档升级流程中为缺少 <code>version</code> 字段的旧存档补全安全兜底。</li>
							</>
						) : (
							<>
								<li><strong>Per-Language Custom Fonts &amp; WOFF2 Subsetting (thanks @oxygenkun / PR #9):</strong> Choose independent fonts per language (SC/TC/JP/EN &amp; bilingual top lines) in Advanced Settings, host custom <code>.woff2</code> or <code>unicode-range</code> sharded fonts in <code>app/fonts/</code> across Python, PowerShell, and Vite servers (great for iOS), and build minimal game-text font shards via <code>npm run fonts:build</code>.</li>
								<li><strong>s081 Arcueid Voice Refinement (fixes Issue #7):</strong> Re-synthesized legacy <code>T1</code> Arcueid clips in <code>s081</code> with fine-tuned <strong>GPT-SoVITS v2ProPlus (FP32)</strong>, removing metallic CFM buzz and abrupt silence cuts, with a scoped cache-busting query so patch upgraders hear the refined audio immediately.</li>
								<li><strong>Source-Build <code>APP_VERSION</code> Fallback &amp; Legacy Save Guard (thanks @Minor555 / PR #5):</strong> Fallback to <code>package.json</code> version when <code>VITE_PACKAGE_VERSION</code> is unset and guard saves missing a <code>version</code> field during upgrade.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.9</span>
						<span className="release-sub">
							{isZh ? "深度稳定性排查 · iOS / 局域网 / 离线启动防呆与底层性能优化" : "Deep Reliability, iOS/LAN Hardening & Launcher Diagnostics"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>iOS / 移动端音频与图片恢复深度加固：</strong>为 <code>OggOpusWorker</code> 增加单任务超时看门狗（杜绝 iOS/锁定模式 Worker 挂起引发的永久队列死锁并自动降级主线程解码）；为 BGM/SE <code>decodeAudioData()</code> 补齐超时保护；修复图片切后台失败后的恢复计数逻辑，唤醒终端后完整重跑重试周期。</li>
								<li><strong>智能离线诊断与启动防呆：</strong>修复相对路径失败未触发离线提示的缺陷，自动区分「缺少 1.3 GB 完整包（误跑 1.4 MB 补丁包/源码 ZIP/解压不全）」与「本地服务被关闭或 iOS a-Shell / 安卓 Termux 切后台冻结」并给出针对性解决指引；全部启动脚本新增 <code>logic.txt</code> 与图片/语音目录完整性预检。</li>
								<li><strong>修复免责声明遮罩吞点击、局域网复制崩溃与老版本 iOS 兼容：</strong>点击免责声明后瞬间穿透 <code>pointer-events</code> 并缩短淡出，彻底避免急点「游戏开始」无响应；修复非 HTTPS 局域网（<code>http://192.168.x.x</code>）点击分享/复制崩溃；为 iOS 14–15.3 补充轻量 ES2022 兼容垫片；离线模式禁用外部 Google Fonts 请求；为 IndexedDB 备份增加 <code>onblocked</code> 与超时保护。</li>
								<li><strong>局域网物理 IP 精准识别与 Win 服务端并发提速：</strong>Windows / Python 启动器自动过滤 Clash/Mihomo TUN（<code>198.18.x.x</code>）、WSL、VMware、Hyper-V、Docker 等虚拟网卡，精准输出手机可直连的 Wi-Fi/以太网局域网 IP；通过 <code>/api/ping</code> 精准识别 18888 端口归属；Windows 服务端预置 .NET <code>ThreadPool.SetMinThreads(32)</code> 消除多连接 Keep-Alive 调度延迟。</li>
							</>
						) : (
							<>
								<li><strong>iOS &amp; Mobile Audio/Image Hardening:</strong> Added per-task watchdog timeouts in <code>OggOpusWorker</code> (preventing permanent decode-queue deadlocks with automatic main-thread fallback), guarded BGM/SE <code>decodeAudioData()</code> with timeouts, and fixed foreground recovery retry cycles in <code>GraphicElement</code>.</li>
								<li><strong>Smart Offline Diagnostics &amp; Preflight Checks:</strong> Fixed local relative-URL failure tracking, distinguished missing 1.3 GB media packs from paused/closed local servers (with iOS a-Shell / Android Termux guidance), and added full launcher integrity checks across all platforms.</li>
								<li><strong>UI, LAN HTTP &amp; Legacy iOS Fixes:</strong> Eliminated click-swallowing during Disclaimer fade-out, added non-HTTPS LAN clipboard fallback, added zero-cost iOS 14–15.3 polyfills (<code>Object.hasOwn</code>, <code>.at()</code>, <code>structuredClone</code>), disabled external font requests offline, and added IndexedDB <code>onblocked</code>/timeout guards.</li>
								<li><strong>True LAN IP Detection &amp; Windows Server Throughput:</strong> Filtered out Clash/TUN (<code>198.18.*</code>), WSL, VMware, Hyper-V, and Docker virtual adapters in both Python and PowerShell servers, verified port 18888 ownership via <code>/api/ping</code>, and raised .NET <code>ThreadPool.SetMinThreads(32)</code> to eliminate Keep-Alive stalls.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.8</span>
						<span className="release-sub">
							{isZh ? "学姐线 Day 5 志贵串音热修与全作 357 幕语音复检" : "Ciel Route Day 5 Shiki Voice Attribution Hotfix"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>修复学姐线 Day 5 志贵变女声：</strong>精准定位并修复「5／朱色残渣」放学后教室（<code>s228</code> 第 7–10 页）志贵 4 句台词误标为希耶尔女声的问题，保留希耶尔全部 10 句有效台词，升级索引缓存版本至 <code>?v=v19f</code> 并复检全作 357 幕 / 9,504 条语音确认无同类漏网。</li>
							</>
						) : (
							<>
								<li><strong>Fixed Ciel Day 5 Shiki Misattribution:</strong> Removed 4 misattributed female TTS lines spoken by Shiki in <code>s228</code> (pages 7–10), bumped voice index cache version to <code>?v=v19f</code>, and audited all 357 scenes / 9,504 voiced lines.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.7</span>
						<span className="release-sub">
							{isZh ? "安卓平板 / 荣耀·华为·小米防卡死与离线加载稳定性深度修复" : "Android Tablet & Local Server Anti-Stall Stability Fix"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>根治图片预载僵尸连接死锁与 CG 无法加载：</strong>修复 <code>graphics.ts</code> 图片预载超时后未清空 <code>img.src</code> 导致占满浏览器 6 条 HTTP/1.1 并发连接、引发最长 5 分钟加载卡死的底层 Bug；可见 CG/背景新增 8 秒停滞看门狗与切回前台自动重载机制，序章及后续 CG 不再永久白屏/黑屏。</li>
								<li><strong>根治文本切换卡死（含序章后段转场）与启动慢：</strong>为场景剧本 <code>.txt</code>、分支逻辑 <code>logic.txt</code> 与启动语言包全面加入超时中止 + 4 次自动退避重试 + <code>logic.txt</code> 提前预热；新增「剧情加载中断」优雅恢复浮层，哪怕安卓平板切后台冻结 Termux 也能在唤醒后自动续载、永不卡死或丢进度。</li>
								<li><strong>修复安卓/荣耀浏览器语音中途失声：</strong>为 <code>AudioContext.resume()</code> 与 <code>decodeAudioData()</code> 加入防死锁超时保护，并在释放 <code>&lt;audio&gt;</code> 时主动 <code>removeAttribute("src") + load()</code> 及时回收安卓 MediaCodec 硬解通道，彻底解决只播前半段语音的问题。</li>
								<li><strong>本地服务器双端深度强化：</strong>Python 服务端新增安卓 Termux 自动 <code>termux-wake-lock</code> 防冻结、24 MB 热点小文件内存 LRU 缓存（避开 <code>/sdcard</code> FUSE 慢速盘）、<code>/api/ping</code> 探活、一键 <code>android_termux_start.sh</code>；Win7–11 PowerShell 服务端新增纯 .NET 2.0 Gzip 压缩提速平板局域网加载；双端同步修复 RFC 9110 <code>304</code> 响应头兼容问题。</li>
							</>
						) : (
							<>
								<li><strong>Fixed 5-Minute Zombie Socket Deadlock &amp; Missing CGs:</strong> Cleared <code>img.src</code> on preload timeouts so timed-out requests never exhaust Chrome/Android's 6 HTTP/1.1 sockets; added an 8s live-image stall watchdog and foreground auto-recovery for all CGs/BGs.</li>
								<li><strong>Fixed Scene Transition Freezes &amp; Slow Startup:</strong> Added timeouts, 4× retries, and early <code>logic.txt</code> preloading across scene scripts and language JSONs, plus a non-destructive scene-recovery overlay that auto-resumes when returning from Termux/a-Shell.</li>
								<li><strong>Fixed Android Mid-Scene Voice Dropouts:</strong> Guarded <code>AudioContext.resume()</code> and <code>decodeAudioData()</code> with timeouts and properly released Android MediaCodec slots on <code>&lt;audio&gt;</code> stop.</li>
								<li><strong>Server Upgrades:</strong> Added Termux auto <code>termux-wake-lock</code>, 24 MB small-file RAM LRU cache (bypassing slow Android <code>/sdcard</code> FUSE), <code>/api/ping</code>, <code>android_termux_start.sh</code>, Win7–11 Gzip compression for LAN play, and RFC 9110 <code>304</code> header compliance.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.6</span>
						<span className="release-sub">
							{isZh ? "本地磁盘永久自动存档 · 彻底根治手机端每次重开丢档" : "Automatic Local Disk Saves · Zero Save Loss on Mobile & Desktop"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>新增本地磁盘永久自动存档（三层防丢架构）：</strong>本地服务器新增 <code>/api/local-save</code>，所有手动/快速存档、已读剧情、CG 收集、偏好设置与当前阅读进度自动原子写入游戏目录 <code>saves/tsukihime_autosave.thfull</code>（含 <code>.bak</code> 损坏自愈备份与 IndexedDB 镜像）。手机端即使被系统杀后台、清理缓存、更换局域网 IP/端口、无痕模式或切换 Safari/桌面图标，下次打开也会<strong>自动无感恢复全部存档</strong>，不再需要每次手动导出导入！</li>
								<li><strong>电脑 ↔ 手机局域网进度自动互通：</strong>使用 <code>手机局域网游玩.bat</code> 或 <code>--lan</code> 模式时，电脑与手机共用同一份 <code>saves/tsukihime_autosave.thfull</code>，换设备打开直接接着玩；拷贝整个游戏目录到新电脑存档也自动跟着走。</li>
								<li><strong>修复存档读取与导出细节问题：</strong>修复标题页「继续阅读」按钮偶发异步竞态不显示、修复空存档列表调用异常、修复 iOS Safari 手动导出 <code>.thfull</code> 因过早释放 Blob URL 导致下载失败的问题，并在「环境设置 → 进阶设置」新增本地落盘状态提示与一键同步按钮。</li>
							</>
						) : (
							<>
								<li><strong>Automatic On-Disk Saves (Triple-Layer Persistence):</strong> Added atomic <code>/api/local-save</code> persistence to both Python and Win7–11 PowerShell servers, writing all saves, progress, CGs, preferences, and auto-resume position directly to <code>saves/tsukihime_autosave.thfull</code> (with <code>.bak</code> self-healing + IndexedDB mirror). Mobile browsers clearing <code>localStorage</code>, changing LAN IPs/ports, or killing background tabs now auto-restore seamlessly on launch!</li>
								<li><strong>Seamless PC ↔ Phone LAN Save Continuity:</strong> Playing over LAN Wi-Fi shares the same disk save file automatically across devices.</li>
								<li><strong>Save UX &amp; iOS Export Fixes:</strong> Fixed Title screen Resume button async race, empty-save reduce guard, iOS Safari premature Blob URL revocation on <code>.thfull</code> export, and added live disk-sync status in Advanced Settings.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.5</span>
						<span className="release-sub">
							{isZh ? "手机端（iOS + Android）解码提速与流畅度专项优化" : "Mobile (iOS & Android) Decoding & Performance Upgrade"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>iOS 语音常驻后台 Web Worker 离屏解码：</strong>将苹果 Safari / iPadOS 的 Ogg Opus 解码彻底移出 UI 主线程，WASM 仅编译一次并带周期性零泄漏重置，配合代际优先级队列提前预解码下两句，推进台词预热命中直接 <strong>0 ms</strong> 瞬播，彻底告别主线程卡顿。</li>
								<li><strong>手机端内存、GPU 与音频深度减负：</strong>针对 iOS / Android 收紧图片与音频缓存上限、离线模式零拷贝解码 BGM、错峰预热音效、关闭触屏全屏高斯模糊回读，并修复 iOS 切后台返屏后偶发静音的问题，长玩不闪退。</li>
								<li><strong>本地服务器全面提速 + Wi-Fi 局域网直连：</strong>本地 Python / Windows 启动器均升级为 HTTP/1.1 长连接（Keep-Alive）+ TCP_NODELAY + ETag/304 + 永久不可变缓存 + 文本 Gzip 压缩，并新增 <code>手机局域网游玩.bat</code> / <code>--lan</code> 一键局域网串流，手机无需解压 1.3 GB 也能流畅游玩。</li>
							</>
						) : (
							<>
								<li><strong>Off-Main-Thread Opus Web Worker for iOS/Safari:</strong> Moved all Ogg-Opus WASM decoding off the UI thread into a persistent classic Worker with periodic leak-free resets and generation-scoped priority pre-decoding for instant (&lt;1 ms) steady-state dialogue playback.</li>
								<li><strong>Mobile Memory, GPU &amp; Audio Hardening:</strong> Tightened mobile bitmap/BGM caches, enabled zero-copy local BGM decoding, staggered SE prewarming, disabled heavy coarse-pointer backdrop blurs, and fixed iOS foreground-return audio resume edge cases.</li>
								<li><strong>HTTP/1.1 Keep-Alive, Gzip &amp; LAN Wi-Fi Mode:</strong> Upgraded both Python and Win7–11 PowerShell local servers with persistent connections, ETag/304, immutable caching, Gzip compression, and one-click LAN streaming for phones &amp; tablets.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.4</span>
						<span className="release-sub">
							{isZh ? "全作 AI 语音定向精洗 · 情绪恢复 · Win7 启动器兼容" : "AI Voice Precision Cleanup, Expressive Restoration & Win7 Fix"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>1,418 条 AI 语音定向精洗升级：</strong>使用全 10 角色微调 GPT-SoVITS v2ProPlus (FP32) 定向重录全作高齿音/底噪台词，高频金属电音直降 55.8%、静音底噪再降 13.5 dB，并对 88 条重点情绪名场面二次精修还原，官方 2,825 条 Switch 原配零改动。</li>
								<li><strong>修复 Windows 7 启动黑窗闪退：</strong>重写 Windows 本地服务器为纯 .NET 2.0 / C# 2.0 兼容实现，彻底修复 Win7 双击启动器无文字闪退问题。</li>
							</>
						) : (
							<>
								<li><strong>1,418 AI Voice Lines Upgraded:</strong> Cleaned noisy/sibilant AI clips with fine-tuned 10-character GPT-SoVITS v2ProPlus (FP32) models (-55.8% metallic artifacts, -13.5 dB noise floor) plus an 88-line high-emotion restoration pass, keeping all 2,825 official clips untouched.</li>
								<li><strong>Windows 7 Launcher Fix:</strong> Rewrote the Windows local server in pure C# 2.0 / .NET 2.0 to eliminate blank-window crashes on Windows 7 PowerShell 2.0.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.3</span>
						<span className="release-sub">
							{isZh ? "全年龄版合规调整与底本署名更新" : "All-Ages Edition Update & Credits Revision"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>调整为全年龄向版本：</strong>全站已全面切换为全年龄向版本，原有五条主线、分支选项、存档与结局推进均不受影响。</li>
								<li><strong>社区文本署名调整：</strong>应中文校订社区成员要求，已按意愿调整站内中文底本致谢与署名信息。</li>
							</>
						) : (
							<>
								<li><strong>All-Ages Edition:</strong> Switched the site to an all-ages edition while keeping all main routes, choices, saves, and endings intact.</li>
								<li><strong>Credits Updated:</strong> Updated Chinese script credits per community contributors&apos; request.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.2</span>
						<span className="release-sub">
							{isZh ? "全作剩余配音精修完成" : "Remaining Full-Game Voice Refinement Complete"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>全作剩余配音精修完成：</strong>补完了表里五线、Plus-Disc 与 Eclipse 剩余约 3,900 句 AI 台词重录（涵盖秋叶、希耶尔、翡翠、琥珀、爱尔奎特、罗亚、五月、有彦、青子），全作语音现已全部精修完毕。</li>
								<li><strong>语气与衔接优化：</strong>调整了柔和与日常语气的参考音色，减少停顿生硬与声音发虚的问题，并尽量对齐同场景官配语气，听感更自然连贯。</li>
								<li><strong>流程图支持连贯游玩：</strong>在「剧情树（流程图）」顶部新增「连贯游玩 / 仅单幕回放」切换（默认开启连贯游玩），一键解锁后点击任意章节都能正常进入选项并存档，不再到选项就跳回主菜单。</li>
								<li><strong>语音提前预载防延迟：</strong>加大后续多页台词的提前拉取与后台预解码力度，减少晚高峰或跨网环境下的播音起播延迟。</li>
							</>
						) : (
							<>
								<li><strong>Remaining Voice Refinement Complete:</strong> Finished re-recording the remaining ~3,900 AI voice lines across all five routes, Plus-Disc, and Eclipse for all 9 remaining speakers.</li>
								<li><strong>Smoother Tone &amp; Continuity:</strong> Refined soft and everyday voice tone to reduce awkward pauses and match adjacent official voices more naturally.</li>
								<li><strong>Continuous Play from Flowchart:</strong> Added a &ldquo;Continuous Play / Single Scene Replay&rdquo; toggle (Continuous Play on by default) in the Flowchart so jumping into any unlocked chapter plays straight through choices and supports saving.</li>
								<li><strong>Faster Voice Preloading:</strong> Expanded lookahead voice prefetching across up to 8 pages with background audio pre-decoding to reduce playback latency on slower connections.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9.1</span>
						<span className="release-sub">
							{isZh ? "情绪语音重录 · 老音轨无缝循环 · 平板全屏适配" : "Emotional Voice Re-Recording · Gapless Classic BGM · Tablet Fullscreen"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>2,155 句情绪语音重录：</strong>根据玩家反馈重录了杀尼禄战等战斗高潮及 8 名主要角色的情绪台词，改善语气偏平的问题，并修正「ネロ・カオス」「断った」等日语读音。</li>
								<li><strong>经典老音轨无缝循环：</strong>裁掉「月箱 (2003)」「原始 (2000)」「Ever After (2002)」30 首老音轨头尾自带的静音留白，解决长场景循环播到一半断音的问题。</li>
								<li><strong>平板全屏适配：</strong>补充 iPadOS 与安卓/鸿蒙平板的桌面应用支持；在浏览器选择「分享 → 添加到主屏幕」从桌面图标启动，可隐藏浏览器顶栏全屏游玩。</li>
							</>
						) : (
							<>
								<li><strong>2,155 Emotional Voice Lines Re-Recorded:</strong> Re-recorded combat, dramatic, and expressive lines across 8 main characters (including the Nrvnqsr battle) and fixed Japanese readings like Nrvnqsr Chaos and severed.</li>
								<li><strong>Gapless Classic Soundtracks:</strong> Trimmed legacy CD leading and trailing silence across all 30 classic BGM tracks so long scenes loop cleanly.</li>
								<li><strong>Tablet Fullscreen Support:</strong> Added Home Screen PWA config and safe-area layout so iPadOS and Android tablets can launch cleanly without browser toolbars.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.9</span>
						<span className="release-sub">
							{isZh ? "更多原版官配 · 四套完整音轨 · 长句同步 · 音画更稳" : "More Official Voices, 4 Full Soundtracks & Better Stability"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>大幅扩充原版声优配音：</strong>又补进了 750 多句 Switch 重制版原版配音（目前共近三千句），并重录修复了七百多句怪声、串音或语气发飘的台词，重点拯救了有彦和不少名场面，听感自然很多。</li>
								<li><strong>有声长句连贯显示：</strong>修了长台词“语音都说完了，后半段字还没出来”的问题。现在带语音的长句子会自动连贯打完、只在句末等你点（也可以在「声音设置」里手动开关）。</li>
								<li><strong>修复偶发没声音和画面黑屏：</strong>给背景立绘、BGM 和语音都加上了自动重连，也修了刷新后第一句容易不出声的问题，网络抖动时不容易黑屏或静音了。</li>
								<li><strong>补齐四套音轨（含月姬 R 原声）：</strong>「声音设置」里的「原始 (2000)」「Ever After (2002)」「月箱 (2003)」现在全部独立可用，还新增了「月姬 R (2021)」音轨（收录 32 首官版曲目，名场面和知得留老师都会自动换专属配乐），默认仍保持月箱原配乐，随时可以自己切换。</li>
								<li><strong>新增双语字幕与日文假名注音（默认关闭）：</strong>特别感谢 <strong>B站UP主「空巢老郎」</strong> 贡献的双语方案！在「游戏设置」开启后，日文原文会直接叠在每句中文正上方，并自带离线日文汉字注音（振り仮名，支持按 N5～生僻字调节难度）、选项双语，以及字号与颜色切换；游戏内也可按 <strong>Alt+B</strong> 随时开关。</li>
								<li><strong>换回爱尔奎特初遇官版侧颜 CG：</strong>把街上擦肩而过那幕换成了月姬 R 官版侧颜原图，和 2000 老版构图严丝合缝，来回切换新旧画风对比很爽。</li>
							</>
						) : (
							<>
								<li><strong>More Official Voices &amp; Cleaner Lines:</strong> Added 750+ more official Remake voice clips (nearly 3,000 total) and re-recorded 770+ rough or off-tone lines, especially for Arihiko and key scenes.</li>
								<li><strong>Continuous Voiced Dialogue:</strong> Fixed long lines where the voice finished before the rest of the text appeared. Voiced sentences now flow smoothly to the closing quote (toggleable anytime in Audio Settings).</li>
								<li><strong>Fewer Missing Voices, BGM &amp; Blank Screens:</strong> Added automatic retries for images, music, and voices, and fixed silent first lines after refreshing the page so brief connection drops recover on their own.</li>
								<li><strong>4 Complete Soundtracks (Including Remake 2021):</strong> Original (2000), Ever After (2002), and Tsuki-Bako (2003) now each play their own distinct soundtrack, plus a new Remake (2021) option featuring 32 curated official tracks with scene-specific highlights (including Ciel-Sensei). Default stays unchanged—switch anytime in Audio Settings.</li>
								<li><strong>Optional Bilingual Subtitles &amp; Japanese Furigana (Off by Default):</strong> Special thanks to Bilibili creator <strong>空巢老郎</strong> for contributing the bilingual &amp; furigana patch! Enable in Game Settings to stack Japanese text directly above Chinese (or mix any of the 4 languages), complete with offline Kanji furigana (adjustable N5 to Rare), bilingual choices, customizable size/color, and an instant <strong>Alt+B</strong> toggle.</li>
								<li><strong>Official Arcueid Street-Encounter CG:</strong> Swapped in the matching official Remake side-profile CG for the iconic passing-by scene so Classic ↔ Remake toggling lines up seamlessly.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.8</span>
						<span className="release-sub">
							{isZh ? "全作 380 幕语音逐句纠偏 · 秋叶/琥珀服装统一 · 音效防丢失升级" : "Full-Game Voice Audit, Akiha/Kohaku Outfit Fixes & SE Reliability"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>致歉与感谢：</strong>非常抱歉此前版本出现了志贵与女主语音串音、秋叶校服与常服切错、以及部分剧情音效丢失等影响沉浸感的问题；由衷感谢各位第一时间在评论区和私信里细心反馈的玩家朋友，这次已借机对全作做了逐幕大排查与彻底修复！</li>
								<li><strong>全作 380 幕主线剧情逐句语音纠偏：</strong>全面排查五条路线与结局，清理 <strong>868 句</strong> 误配成女主/他人声音的志贵台词（彻底修复出门遇爱尔奎特、旅馆走廊战黑狗喘气声、酒店战尼禄等处男主串音），并按正确角色声线补配/重录 <strong>990 句</strong> 漏配与错配台词；弱网下语音播放失败还会自动重试一次减少漏播。</li>
								<li><strong>修复秋叶校服与琥珀和服「同场服装反复切换」：</strong>将 5 张误映射为常服的秋叶校服立绘全部替换为官方重制水手服立绘，同时将琥珀 14 张无围裙和服立绘统一替换为官方无围裙版，同场演出服装完全一致。</li>
								<li><strong>彻底修复部分剧情丢失音效（SE）：</strong>修复开场带音效的场景被误掐断、弱网/GC 导致音效丢播、连续砸门等连发音效互掐（改为自然错峰连响）及切后台后循环环境音不恢复的问题，并新增全部核心音效进场预热与强缓存，音效即时稳定发声。</li>
							</>
						) : (
							<>
								<li><strong>Apology &amp; Thanks:</strong> We sincerely apologize for the immersion-breaking voice mix-ups, Akiha/Kohaku outfit flickers, and dropped sound effects in earlier builds — and a huge thank-you to every player who reported them! Those reports prompted a complete 380-scene audit across the entire game.</li>
								<li><strong>Full-Game 380-Scene Voice Speaker Audit:</strong> Removed <strong>868</strong> misassigned lines where Shiki/minor/narration dialogue played with heroine voices (including Day 3 Arcueid alley/hotel &amp; Nrvnqsr corridor fights), freshly dubbed <strong>990</strong> missing or swapped true-character lines across all 5 routes, and added automatic network retry for voice clips.</li>
								<li><strong>Fixed Akiha &amp; Kohaku Outfit Switching:</strong> Replaced 5 mis-mapped Akiha school-uniform sprites with official Remake sailor-uniform sprites and updated 14 apronless Kohaku kimono sprites so outfits never flicker mid-scene.</li>
								<li><strong>Bulletproof Sound Effects (SE):</strong> Fixed opening scene SEs being cut off on load, eliminated WeakRef cache evictions via strong prewarmed SE buffers, added staggered rapid-burst playback (e.g., hotel door banging), and restored looping ambient SEs after tab/mobile audio recovery.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.7</span>
						<span className="release-sub">
							{isZh ? "33 幕《知得留老师》全配音补齐 · 深度稳定性与性能优化" : "Full Ciel-Sensei Voice Dubbing & Deep Stability Polish"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>全 33 幕《教教我吧！知得留老师！》补齐完整日语配音：</strong>新增并校订 358 句小剧场日配（共 407 句，覆盖全部 33 幕），包含希耶尔老师全部授课与结局祝贺、补齐漏配的猫姬台词、修正 4 处角色串音及「知得留」等日语读音，全 4 种语言与历史记录 🔊 重听同步生效。</li>
								<li><strong>多项界面与交互修复：</strong>修复画廊看大图或弹窗时按 Esc / 右键误退回标题、弹窗关闭偶发卡住、游戏内菜单按钮反复点击异常、存档页误触删除与弱网进场失败等问题，并修复无语音台词误打断正在解码的语音。</li>
								<li><strong>流畅度与长玩体验升级：</strong>清理了长玩后音效节点与全局按键监听累积泄漏，优化了画廊防扫过抢网速、剧情树悬停响应、继续阅读 / 读档提前预载及切后台动画恢复，严格无痕模式下也能稳定运行。</li>
							</>
						) : (
							<>
								<li><strong>Complete Japanese Dubbing for All 33 &ldquo;Teach Me, Ciel-Sensei!&rdquo; Theaters:</strong> Added and refined 358 voice clips (407 total across all 33 mini-theaters), covering Ciel-sensei&rsquo;s full lectures &amp; ending congratulations, missing Neco-Arc lines, 4 speaker fixes, and Japanese reading corrections across all 4 languages and History replay.</li>
								<li><strong>Interaction &amp; Stability Fixes:</strong> Fixed Esc/right-click exiting to Title while viewing Gallery CGs or dialogs, stuck closing dialogs, menu button toggle glitches, save-screen Delete guards, weak-network script retries, and unvoiced lines interrupting in-flight voice decoding.</li>
								<li><strong>Long-Session Performance Polish:</strong> Eliminated accumulated UI audio &amp; keyboard listener leaks, prevented mouse sweeps across Gallery cards from saturating bandwidth, sped up Flowchart hover and Continue/Load prefetching, added background-tab animation recovery, and hardened strict private-browsing support.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.6</span>
						<span className="release-sub">
							{isZh ? "剧情树图标修复 · 画廊与选关大幅提速 · 流畅度升级" : "Flowchart Thumbnails Fixed & Faster Loading"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>修复剧情树节点缩略图全黑：</strong>补齐了全部 16:9 重制画风的剧情树缩略图，现在打开「场景」能直观看到每个分支的对应画面。</li>
								<li><strong>画廊浏览更快、点开大图不再久等：</strong>补全了漏掉的缩略图并优化了加载顺序；点开 CG 会先秒出预览再平滑变清晰，切换差分不再抢占网速。</li>
								<li><strong>选中剧情与读档进入明显提速：</strong>压缩了体积偏大的高清背景与 CG，点选章节、结局或读档时会提前加载下一幕，不再在进入剧情时顺带加载用不到的界面资源，并修复了电脑端语音重复下载的问题。</li>
								<li><strong>界面更顺滑省电：</strong>修复了 Plus-Disc 番外篇场景封面破图，移除藏在背景后空跑的动画特效，手机和笔记本翻页浏览更流畅。</li>
							</>
						) : (
							<>
								<li><strong>Fixed Blank Flowchart Thumbnails:</strong> Generated full 16:9 remastered spritesheets for all Flowchart nodes so every branch preview displays cleanly.</li>
								<li><strong>Faster Gallery &amp; Instant CG Preview:</strong> Added missing thumbnails, lazy-loading, hover prefetch, and instant blur-up previews when opening CGs.</li>
								<li><strong>Faster Scene &amp; Event Entry:</strong> Slimmed oversized HD BGs/CGs, added early scene prefetching, stopped eager loading of closed menus/unused fonts, and eliminated desktop voice double-downloads.</li>
								<li><strong>Smoother Performance &amp; Plus-Disc Fix:</strong> Fixed broken Plus-Disc scene card previews and removed hidden background canvas animations for smoother scrolling.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.5</span>
						<span className="release-sub">
							{isZh ? "全语音防漏播 · 串音清理 · iPhone 静音键修复" : "Full 4-Language Voices, Speaker Cleanup & iPhone Audio"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>修复全游戏近 3,000 句台词漏播语音：</strong>之前只要台词前半句带停顿或字数很短（如序章青子、刚到学校见到学姐的不少对话），就会跳过不放语音；现在已全面补回，不再「这句有声、下句突然静音」。</li>
								<li><strong>全 4 种语言均已支持完整日语配音：</strong>除简体中文外，切换到 <strong>繁體中文、日本語、English</strong> 游玩也能正常听见全程配音，历史记录点句重听同样生效。</li>
								<li><strong>彻底排查并清理角色串音：</strong>移除了 151 条误配成女主声音的志贵/路人台词与纯旁白，并用正确角色声线重新录制了 58 条女主间串音的台词（涵盖秋叶、翡翠、琥珀、希耶尔与弓塚五月）。</li>
								<li><strong>修复 iPhone 开静音键没声音：</strong>优化了苹果手机的音频通道与触摸唤醒，现在 iPhone 拨到静音模式也能正常播放背景音乐、音效和配音（若从 B 站/微信内置浏览器打开仍无声，点右上角「在 Safari 中打开」即可）。</li>
							</>
						) : (
							<>
								<li><strong>Rescued ~3,000 Skipped Voice Lines:</strong> Fixed mid-line pause truncation and short-quote filtering so dialogue lines no longer go silently skipped.</li>
								<li><strong>Full Voice Support Across All 4 Languages:</strong> Simplified Chinese, Traditional Chinese, Japanese, and English now all trigger Japanese voice acting (including History replay).</li>
								<li><strong>Cross-Speaker Cleanup &amp; 58 True-Heroine Re-Dubs:</strong> Removed 151 misassigned male/narration clips and re-dubbed 58 swapped heroine lines with the correct character voices.</li>
								<li><strong>iPhone Silent-Switch Audio Fix:</strong> Switched iOS Web Audio to playback session mode so BGM, SFX, and voices play normally even when the physical silent switch is on.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.4</span>
						<span className="release-sub">
							{isZh ? "苹果 Safari 声音修复 & 流畅度热修" : "Safari Audio Fix & Smoothness Hotfixes"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>彻底修复苹果 Mac / iPad / iPhone Safari 没声音：</strong>为全部背景音乐和音效补齐了苹果原生格式，并优化了音频启动机制，现在用 Safari 游玩也能正常听见背景音乐、音效和角色语音。（如刚更新没听见，请强刷新一次页面）</li>
								<li><strong>修复快速滚动滚轮翻页会卡住的问题：</strong>修好了语音还没播完时连续滚轮跨页导致画面卡死不动的 bug，现在快速翻页同样顺滑。</li>
								<li><strong>修复画廊「一键全解锁」即时刷新：</strong>在画廊或结局页点击「一键解锁全 CG/剧情」后立刻就能看到全部解锁画面，不用再手动切换角色标签。</li>
							</>
						) : (
							<>
								<li><strong>macOS / iPad / iPhone Safari Full Audio Fix:</strong> Added native Apple AAC audio for all BGM &amp; SE plus improved audio wake-up so Safari plays music, SFX, and voices reliably.</li>
								<li><strong>Fixed Mouse-Wheel Freeze:</strong> Resolved a freeze when scrolling quickly across page breaks while voice lines are still playing.</li>
								<li><strong>Instant Unlock-All Refresh:</strong> Toggling Unlock All in Gallery / Endings now updates the active tab immediately.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.3</span>
						<span className="release-sub">
							{isZh ? "语音体验升级 · 番外配音 · 画廊秒开" : "Voice UX, Plus-Disc Dubbing & Faster Gallery"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>自动阅读会等语音说完再翻页：</strong>开启自动模式时不再把角色台词说到一半就切掉（可在「环境设置 → 声音设置」随时开关）。</li>
								<li><strong>番外篇 Plus-Disc 新增角色配音：</strong>《月茶》全六位女主吐槽茶话会、《火曜日の実験室》和《幻视同盟》电话彩蛋共新增 274 句配音。</li>
								<li><strong>随时重听语音：</strong>对话历史里每句有配音的台词旁都有 🔊 按钮，点哪句重听哪句；游戏界面右下角也加了触屏 🔊 重播键，手机和 iPad 轻点即可重听。</li>
								<li><strong>画廊浏览提速约 10 倍：</strong>画廊预览图大幅提速，点开大图依然是高清重制画面；跨章节切场加载也更顺畅。</li>
								<li><strong>主角志贵语音开关 + 手机竖屏全解锁：</strong>声音设置里可切换志贵「仅官配高光 / 静音」；手机竖屏进入「其他」底部栏也能直接点「全解锁」。</li>
							</>
						) : (
							<>
								<li><strong>Auto-Play Waits for Voice:</strong> Auto mode now waits for spoken lines to finish before advancing (toggleable in Audio Settings).</li>
								<li><strong>Plus-Disc Voice Dubbing:</strong> Added 274 curated voice lines across Geccha, Experiment, and Alliance cameos.</li>
								<li><strong>One-Tap Voice Replay:</strong> Replay any voiced line in History or tap the subtle in-game 🔊 button on touch devices.</li>
								<li><strong>10× Faster Gallery &amp; Smoother Chapter Transitions:</strong> Lightweight gallery previews (full-view remains HD) and seamless cross-scene preloading.</li>
								<li><strong>Shiki Voice Toggle &amp; Mobile Portrait Unlock-All:</strong> Choose Official Highlights or Muted for Shiki, plus a portrait Unlock-All shortcut in Extra.</li>
							</>
						)}
					</ul>
				</section>

				<section className="release-block">
					<div className="release-heading">
						<span className="release-badge past">v1.2</span>
						<span className="release-sub">
							{isZh ? "32 张立绘 CG 精修 · 一键全解锁 · 语音错位修正" : "32 Reworked Artworks, Unlock All & Voice Fixes"}
						</span>
					</div>
					<ul>
						{isZh ? (
							<>
								<li><strong>32 张重点角色立绘与 CG 精修：</strong>重点优化了琥珀、秋叶、翡翠、爱尔奎特、希耶尔、弓冢五月的面部神态与整体画风统一感。</li>
								<li><strong>新增「一键解锁全 CG / 全结局 / 全剧情」：</strong>老玩家可在「其他」或「环境设置」一键开启，直达任意章节和里线，随时可关闭恢复。</li>
								<li><strong>大幅优化连点加载与全本语音错位：</strong>修正序章青子、教室学姐、宅邸秋叶与翡翠等 288 句台词配音归属，并显著减少快速翻页等待。</li>
							</>
						) : (
							<>
								<li><strong>32 Reworked Sprites &amp; CGs:</strong> Improved facial consistency and cohesive cel-shaded artwork across key heroines.</li>
								<li><strong>One-Click Unlock All:</strong> Reversible Unlock-All toggle in Extra and Settings to jump straight to any route or CG.</li>
								<li><strong>Faster Loading &amp; 288 Voice Fixes:</strong> Reduced fast-click loading delays and corrected 288 dialogue speaker assignments.</li>
							</>
						)}
					</ul>
				</section>
			</div>

			<Button
				onClick={hide}
				className="close-btn"
				audio={audio}
				clickSound="close"
				nav-auto={1}
			>
				{strings.close}
			</Button>
		</Modal>
	)
}
