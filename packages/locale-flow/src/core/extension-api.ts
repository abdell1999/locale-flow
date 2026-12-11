/** `browser` (Firefox, Safari, WXT) or `chrome`, looked up at call time. */
export function extensionApi(): any {
  try {
    const g = globalThis as any
    return g.browser ?? g.chrome
  } catch {
    return undefined
  }
}
