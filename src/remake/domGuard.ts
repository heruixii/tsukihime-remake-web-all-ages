/**
 * Defensive DOM guard against third-party browser DOM mutations (React issue #11538).
 *
 * Mobile browsers (e.g. iOS Quark / Safari Translate / iOS Data Detectors / UC / Baidu /
 * Chrome Translate / browser extensions) sometimes wrap or reparent React-managed `#text`
 * or `<span>` nodes (for example inside `<font>` or `<a x-apple-data-detectors>`).
 * When React later unmounts or updates those nodes during page transitions, native
 * `Node.prototype.removeChild` / `insertBefore` throws:
 *   DOMException: NotFoundError: The object can not be found here.
 *
 * This guard keeps the normal path (`child.parentNode === this`) 100% untouched (single
 * pointer comparison) and ONLY intercepts calls that are otherwise guaranteed to throw
 * `NotFoundError`, gracefully detaching or preserving order instead of crashing the game.
 */

const GUARD_INSTALLED = Symbol.for("tsuki_dom_mutation_guard_v1")

function installLegacyBrowserPolyfills(): void {
  // Zero-cost fallbacks for iOS 14 / 15.0-15.3 Safari & older mobile WebViews
  if (typeof Object.hasOwn !== "function") {
    Object.defineProperty(Object, "hasOwn", {
      value: (obj: object, prop: PropertyKey) => Object.prototype.hasOwnProperty.call(obj, prop),
      configurable: true,
      writable: true,
    })
  }
  const atPolyfill = function <T>(this: ArrayLike<T>, n: number): T | undefined {
    const len = this.length >>> 0
    const rel = Math.trunc(n) || 0
    const k = rel < 0 ? len + rel : rel
    if (k < 0 || k >= len) return undefined
    return this[k]
  }
  if (typeof Array.prototype.at !== "function") {
    Object.defineProperty(Array.prototype, "at", { value: atPolyfill, configurable: true, writable: true })
  }
  if (typeof String.prototype.at !== "function") {
    Object.defineProperty(String.prototype, "at", { value: atPolyfill, configurable: true, writable: true })
  }
  if (typeof Uint32Array !== "undefined" && typeof Uint32Array.prototype.at !== "function") {
    Object.defineProperty(Uint32Array.prototype, "at", { value: atPolyfill, configurable: true, writable: true })
  }
  if (typeof globalThis !== "undefined" && typeof globalThis.structuredClone !== "function") {
    const deepClone = <T>(val: T): T => {
      if (val === null || typeof val !== "object") return val
      if (val instanceof Date) return new Date(val.getTime()) as unknown as T
      if (Array.isArray(val)) return val.map((item) => deepClone(item)) as unknown as T
      const out: Record<string, unknown> = {}
      for (const key of Object.keys(val as Record<string, unknown>)) {
        out[key] = deepClone((val as Record<string, unknown>)[key])
      }
      return out as T
    }
    ;(globalThis as unknown as { structuredClone: typeof deepClone }).structuredClone = deepClone
  }
}

export function installDomMutationGuard(): void {
  installLegacyBrowserPolyfills()
  if (typeof window === "undefined" || typeof Node === "undefined") return
  const proto = Node.prototype as Node & { [GUARD_INSTALLED]?: boolean }
  if (proto[GUARD_INSTALLED]) return
  proto[GUARD_INSTALLED] = true

  let warnCount = 0
  const logOnce = (op: string) => {
    if (warnCount < 5) {
      warnCount++
      console.warn(`[domGuard] Recovered from external DOM mutation during ${op}`)
    }
  }

  const origRemoveChild = Node.prototype.removeChild
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (!child || child.parentNode === this) {
      return origRemoveChild.call(this, child) as T
    }
    logOnce("removeChild")
    // If a browser translator/detector wrapped `child` inside a synthetic element still under `this`,
    // detach `child` from its wrapper and clean up any empty wrapper left behind.
    try {
      const actualParent = child.parentNode
      if (actualParent && this.contains(actualParent)) {
        origRemoveChild.call(actualParent, child)
        if (actualParent !== this && actualParent.childNodes.length === 0 && actualParent.parentNode) {
          origRemoveChild.call(actualParent.parentNode, actualParent)
        }
      }
    } catch {
      // Ignore secondary errors from hostile extension wrappers
    }
    return child
  }

  const origInsertBefore = Node.prototype.insertBefore
  Node.prototype.insertBefore = function <T extends Node>(newNode: T, referenceNode: Node | null): T {
    if (!referenceNode || referenceNode.parentNode === this) {
      return origInsertBefore.call(this, newNode, referenceNode) as T
    }
    logOnce("insertBefore")
    // Walk up from `referenceNode` to find the direct child of `this` that now wraps it,
    // preserving exact visual ordering if a browser wrapped a sibling in `<font>` / `<a>`.
    try {
      let anchor: Node | null = referenceNode
      while (anchor && anchor.parentNode && anchor.parentNode !== this) {
        anchor = anchor.parentNode
      }
      if (anchor && anchor.parentNode === this) {
        return origInsertBefore.call(this, newNode, anchor) as T
      }
    } catch {
      // Fall through to safe append
    }
    return origInsertBefore.call(this, newNode, null) as T
  }
}
