import { useEffect, useState } from "react"

// hide mouse cursor when it has not moved for 5s

type Props = {
	hideDelay?: number
}
export const useMousePointer = ({hideDelay = 5000}: Props = {})=> {
	const [mouseCursorVisible, setMouseCursorVisible] = useState<boolean>(true)

	useEffect(()=> {
		let timeout: ReturnType<typeof setTimeout> | undefined
		let visible = true
		let lastReset = 0

		const hideCursor = ()=> {
			visible = false
			setMouseCursorVisible(false)
		}
		const scheduleHide = ()=> {
			if (timeout !== undefined) clearTimeout(timeout)
			timeout = setTimeout(hideCursor, hideDelay)
		}
		const showCursor = ()=> {
			const now = performance.now()
			if (!visible) {
				visible = true
				setMouseCursorVisible(true)
				lastReset = now
				scheduleHide()
			} else if (now - lastReset >= 250) {
				lastReset = now
				scheduleHide()
			}
		}
		scheduleHide()
		window.addEventListener('mousemove', showCursor, { passive: true })
		return ()=> {
			if (timeout !== undefined) clearTimeout(timeout)
			window.removeEventListener('mousemove', showCursor)
		}
	}, [hideDelay])

	return mouseCursorVisible
}