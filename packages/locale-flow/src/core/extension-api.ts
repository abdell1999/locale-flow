/** The `api` you pass (e.g. WXT's `browser`), else the `browser` or `chrome` global, looked up at call time. */
export function extensionApi(api?: unknown): any {
  if (api) return api
  try {
    const g = globalThis as any
    return g.browser ?? g.chrome
  } catch {
    return undefined
  }
}
