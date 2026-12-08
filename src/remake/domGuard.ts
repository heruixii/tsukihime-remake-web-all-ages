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

export function installDomMutationGuard(): void {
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
