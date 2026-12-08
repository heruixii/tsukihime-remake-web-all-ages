import { ViewRatio } from "../../constants"
import { useObserver } from "../../utils/Observer"
import { useCallback, useEffect, useRef } from "react"
import styles from "../styles/ratio.module.scss"

type Props = {
	obj: {
		fixedRatio: ViewRatio
	}
	defaultRatio?: ViewRatio
} & React.HTMLAttributes<HTMLDivElement>
const RatioContainer = ({obj, defaultRatio = ViewRatio.unconstrained, children, ...props}: Props) => {
	const ref = useRef<HTMLDivElement>(null)

	const applyRatio = useCallback((ratio: ViewRatio) => {
		if (!ref.current) return
		const effectiveRatio = ratio == ViewRatio.unconstrained ? defaultRatio : ratio
		if (effectiveRatio == ViewRatio.unconstrained) {
			ref.current.style.setProperty('--ratio', "initial")
		} else {
			ref.current.style.setProperty('--ratio', `${effectiveRatio}`)
		}
	}, [defaultRatio])

	useObserver(applyRatio, obj, "fixedRatio")

	useEffect(() => {
		applyRatio(obj.fixedRatio)
	}, [obj, obj.fixedRatio, applyRatio])

	return (
		<div ref={ref} className={styles["parent-container"]} {...props}>
			<div className={styles["ratio-container"]}>
				{children}
			</div>
		</div>
	)
}

export default RatioContainer