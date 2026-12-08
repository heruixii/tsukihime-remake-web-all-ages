import { APP_VERSION } from "app/utils/constants";
import "../styles/crash.scss"
import { getErrorMessage } from "react-error-boundary"


/**
 * Display on crash
 * Used as a fallback component for ErrorBoundary
 * - Should use as few dependencies as possible
 */
type Props = {
	error: unknown
}
const PageCrash = ({ error }: Props) => {
	const isZh = typeof navigator === "undefined" || (navigator.language || "zh").toLowerCase().startsWith("zh")
	const reloadPage = () => window.location.reload()

	if (!(error instanceof Error)) {
		return (
			<div id="page-crash" className="page">
				<div className="crash-content">
					<h1>{getErrorMessage(error)}</h1>
					<div className="crash-actions">
						<button type="button" className="crash-btn" onClick={reloadPage}>
							{isZh ? "刷新页面继续" : "Reload Page"}
						</button>
						<a className="crash-btn secondary" href={import.meta.env.BASE_URL}>
							{isZh ? "返回标题界面" : "Go back to the home page"}
						</a>
					</div>
				</div>
			</div>
		)
	}

	return (
		<div id="page-crash" className="page">
			<div className="crash-content">
				<h1>{isZh ? "页面发生意外中断" : "An error has occurred"}</h1>
				<p className="desc">
					{isZh
						? "通常是浏览器内置翻译、阅读模式或插件修改了页面元素导致。您的存档已保存在本地，点击下方刷新即可继续游玩；如频繁出现，建议关闭该浏览器的网页翻译/智能插件或换用 Safari / Chrome。"
						: "If this is the first time you've launched this application on this browser, you may need to update it, disable page translation/extensions, or try another browser."}
				</p>
				<div className="crash-actions">
					<button type="button" className="crash-btn" onClick={reloadPage}>
						{isZh ? "刷新并继续游戏" : "Reload & Continue"}
					</button>
					<a className="crash-btn secondary" href={import.meta.env.BASE_URL}>
						{isZh ? "返回标题界面" : "Go back to the home page"}
					</a>
				</div>
				<div className="code">
					<div className="summary">
						{error?.message}<div className="ver">v{APP_VERSION}</div>
					</div>
					<p>
						{error?.stack}
					</p>
				</div>
			</div>
		</div>
	)
}

export default PageCrash