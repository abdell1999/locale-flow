// Stand-in for '#app' so Vite can resolve it; the tests replace it with vi.mock.
export const defineNuxtPlugin = (fn: unknown) => fn
export const useRuntimeConfig = () => ({ public: {} })
