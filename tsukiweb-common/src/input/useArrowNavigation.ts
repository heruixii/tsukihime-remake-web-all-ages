import { directionalNavigate } from "./arrowNavigation"
import { EventFilter, useEventActions } from "./eventActions"
import { useRef, RefObject, useEffect, useCallback } from "react"

const backMap = new Map<Node, VoidFunction>()
const CAPTURE_OPTS: AddEventListenerOptions = { capture: true }

function handleBack(source: Node|null) {
	let node: Node|null = source
	while (node && node != document.body && !backMap.has(node)) {
		node = node.parentNode
	}
	if (node && node != document && node != document.body) {
		const back = backMap.get(node)
		if (back) {
			back()
			return true
		}
	}
	// If focus was outside an open overlay (e.g. Lightbox backdrop or <dialog open>),
	// close the top-most overlay rather than navigating the underlying screen.
	const overlays = document.querySelectorAll<HTMLElement>(".yarl__root, dialog[open]")
	for (let i = overlays.length - 1; i >= 0; i--) {
		const overlay = overlays[i]
		const overlayBack = backMap.get(overlay)
		if (overlayBack) {
			overlayBack()
			return true
		}
		if (overlay.tagName === "DIALOG") {
			return false
		}
	}
	const back = backMap.get(document.body)
	if (!back)
		return false
	back()
	return true
}

function callback(action: string, evt: KeyboardEvent, ...args: any) {
	switch (action) {
		case "nav" : 
			const handled = directionalNavigate(args[0])
			if (!handled && args[0] == "out") {
				return handleBack(document.activeElement)
			}
			return handled
		case "none":
			return true
		default :
			throw Error(`Unknown action ${action}`)
	}
}

export const useArrowNavigation = (binding: Record<'nav', EventFilter[]>) =>
	useEventActions(binding, callback, document, CAPTURE_OPTS)


export function registerBack(root: Node, callback: VoidFunction) {
	backMap.set(root, callback)
}
export function unregisterBack(root: Node) {
	backMap.delete(root)
}

export function useNavBackRef<T extends Node>(back: VoidFunction,
		refObj: RefObject<T|null> = useRef(null)) {

	const callback = useCallback((node: T|null)=> {
		if (node)
			backMap.set(node, back)
		else if (refObj.current)
			backMap.delete(refObj.current)
		refObj.current = node
	}, [back, refObj])
	return callback
}

export const useDefaultNavBack = (back: VoidFunction)=> {
	useEffect(()=> {
		backMap.set(document.body, back)
		return ()=> {
			if (backMap.get(document.body) === back) {
				backMap.delete(document.body)
			}
		}
	}, [back])
}