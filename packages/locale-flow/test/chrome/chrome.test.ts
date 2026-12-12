import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createExtensionLocale, formatMessage, loadMessages, loadMessagesBatch, registerLocaleRelay, type ChromeMessages,
} from '../../src/chrome/index'
import { memoryStorage } from '../../src/core/storage'

const g = globalThis as any
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const files: Record<string, ChromeMessages> = {
  en: {
    title: { message: 'Title' },
    onlyEn: { message: 'Only in English' },
    count: { message: '$1 of $2' },
  },
  es: {
    title: { message: 'Título' },
    count: { message: '$1 de $2' },
  },
  fr: {
    title: { message: 'Titre' },
  },
}

let delays: Record<string, number[]> = {}
let fetchMock: ReturnType<typeof vi.fn>

function stubBrowser(opts: { uiLanguage?: string } = {}) {
  const listeners = new Set<(...args: any[]) => any>()
  const getMessage = vi.fn((key: string, subs?: string[]) => {
    if (key === 'fromChrome') return 'Chrome text'
    if (key === 'withSubs') return `subs:${(subs ?? []).join(',')}`
    return ''
  })
  g.browser = {
    runtime: {
      getURL: (path: string) => `chrome-extension://abc/${path}`,
      sendMessage: vi.fn(
        (message: unknown) =>
          new Promise((resolve, reject) => {
            for (const listener of listeners) {
              let done = false
              const result = listener(message, {}, (response: unknown) => {
                done = true
                resolve(response)
              })
              if (result === true || done) return
              if (result && typeof result.then === 'function') {
                result.then(resolve, reject)
                return
              }
            }
            reject(new Error('Could not establish connection. Receiving end does not exist.'))
          }),
      ),
      onMessage: {
        addListener: (l: any) => listeners.add(l),
        removeListener: (l: any) => listeners.delete(l),
        hasListener: (l: any) => listeners.has(l),
      },
    },
    i18n: {
      getMessage,
      getUILanguage: () => opts.uiLanguage ?? 'en',
    },
    storage: {},
  }
  return { getMessage, listeners }
}

beforeEach(() => {
  delays = {}
  fetchMock = vi.fn(async (url: string) => {
    const m = /_locales\/([^/]+)\/messages\.json$/.exec(String(url))
    const locale = m?.[1]
    const ms = locale ? delays[locale]?.shift() : undefined
    if (ms) await wait(ms)
    if (!locale || !files[locale]) return new Response('not found', { status: 404 })
    return new Response(JSON.stringify(files[locale]), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  // Node's own `localStorage` global shadows happy-dom's and warns when read; page locales read it.
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, String(v)),
  })
  document.documentElement.lang = 'xx'
})

afterEach(() => {
  delete g.browser
  delete g.chrome
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('formatMessage', () => {
  it('replaces named placeholders, positional substitutions and $$', () => {
    expect(formatMessage({ message: 'Hi $USER$, $$5', placeholders: { user: { content: '$1' } } }, 'Ana')).toBe('Hi Ana, $5')
    expect(formatMessage({ message: '$1 of $2' }, [1, 3])).toBe('1 of 3')
  })

  it('missing substitutions become empty, unknown placeholders stay, substitutions are not re-expanded', () => {
    expect(formatMessage({ message: '[$1|$2]' }, 'a')).toBe('[a|]')
    expect(formatMessage({ message: 'x $NOPE$ y' })).toBe('x $NOPE$ y')
    expect(formatMessage({ message: '$1 $2' }, ['$2', 'b'])).toBe('$2 b')
    expect(formatMessage({ message: '$Name$!', placeholders: { NAME: { content: 'Bo' } } })).toBe('Bo!')
  })
})

// Expected values are what chrome.i18n.getMessage returned in Chromium 159 (Playwright chromium-1255)
// for the same messages.json entry, loaded as an unpacked MV3 extension with default_locale "en".
describe('formatMessage pinned against chrome.i18n', () => {
  it('missing substitution: chrome.i18n gives "[a|]" and "[|]"', () => {
    expect(formatMessage({ message: '[$1|$2]' }, ['a'])).toBe('[a|]')
    expect(formatMessage({ message: '[$1|$2]' })).toBe('[|]')
  })

  it('numbers and a single string: chrome.i18n gives "1 of 3" and "x of "', () => {
    expect(formatMessage({ message: '$1 of $2' }, [1, 3])).toBe('1 of 3')
    expect(formatMessage({ message: '$1 of $2' }, 'x')).toBe('x of ')
  })

  it('$NAME$ without substitutions: chrome.i18n gives "Hi Bob!" and "Hi , $5"', () => {
    expect(formatMessage({ message: 'Hi $USER$!', placeholders: { user: { content: 'Bob' } } })).toBe('Hi Bob!')
    expect(formatMessage({ message: 'Hi $USER$, $$5', placeholders: { user: { content: '$1' } } })).toBe('Hi , $5')
    expect(formatMessage({ message: 'Hi $USER$, $$5', placeholders: { user: { content: '$1' } } }, ['Ana'])).toBe('Hi Ana, $5')
  })

  it('placeholder name in another case: chrome.i18n gives "Bo!"', () => {
    expect(formatMessage({ message: '$Name$!', placeholders: { NAME: { content: 'Bo' } } })).toBe('Bo!')
  })

  it('$1 next to a placeholder: chrome.i18n gives "5 kg" for "$1 $UNIT$"', () => {
    expect(formatMessage({ message: '$1 $UNIT$', placeholders: { unit: { content: 'kg' } } }, ['5'])).toBe('5 kg')
  })

  it('runs of $ lose one $: chrome.i18n gives "a $ b $$$ c $1" and "a$$b $$1"', () => {
    expect(formatMessage({ message: 'a $$ b $$$$ c $$1' }, ['X'])).toBe('a $ b $$$ c $1')
    expect(formatMessage({ message: 'a$$$b $$$1' }, ['S'])).toBe('a$$b $$1')
  })

  it('a lone $ is dropped with the next character: chrome.i18n gives "cost 5  " and "end "', () => {
    expect(formatMessage({ message: 'cost $ 5 $0 $a' })).toBe('cost 5  ')
    expect(formatMessage({ message: 'end $' })).toBe('end ')
  })

  it('placeholder content is formatted, substitutions are not: chrome.i18n gives "[$  B]" and "[$$ $x]"', () => {
    expect(formatMessage({ message: '[$P$]', placeholders: { p: { content: '$$ $x $2' } } }, ['A', 'B'])).toBe('[$  B]')
    expect(formatMessage({ message: '[$1]' }, ['$$ $x'])).toBe('[$$ $x]')
    expect(formatMessage({ message: '$1 $2' }, ['$2', 'b'])).toBe('$2 b')
  })

  it('only $1-$9 exist: chrome.i18n gives "1 9 10" for "$1 $9 $10" with 9 substitutions', () => {
    expect(formatMessage({ message: '$1 $9 $10' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9'])).toBe('1 9 10')
  })

  it('more than 9 substitutions: chrome.i18n gives undefined; formatMessage ignores the extra ones', () => {
    const ten = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']
    expect(formatMessage({ message: '$1 $9 $10' }, ten)).toBe('1 9 10')
  })

  it('Chrome refuses to load an unknown $NAME$ ("Variable $NOPE$ used but not defined."); formatMessage leaves it', () => {
    expect(formatMessage({ message: 'x $NOPE$ y' })).toBe('x $NOPE$ y')
  })

  it('a $ before a non-ASCII character: chrome.i18n drops one UTF-8 byte (U+FFFD left); formatMessage drops the character', () => {
    expect(formatMessage({ message: 'x$\u{1F600}y $éz' })).toBe('xy z')
  })

  it('message keys in any case: chrome.i18n gives "mixed key" for MixedKey, mixedkey and MIXEDKEY', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('en') })
    await loc.ready
    expect(loc.t('onlyEn')).toBe('Only in English')
    expect(loc.t('onlyen')).toBe('Only in English')
    expect(loc.t('ONLYEN')).toBe('Only in English')
  })
})

describe('loadMessages', () => {
  it('page context fetches the file through runtime.getURL', async () => {
    stubBrowser()
    expect(await loadMessages('es', 'page')).toEqual(files.es)
    expect(fetchMock).toHaveBeenCalledWith('chrome-extension://abc/_locales/es/messages.json')
  })

  it('returns null on 404, missing API, bad locale or rejected sendMessage', async () => {
    expect(await loadMessages('es', 'page')).toBeNull()
    stubBrowser()
    expect(await loadMessages('de', 'page')).toBeNull()
    expect(await loadMessages('../secret', 'page')).toBeNull()
    expect(await loadMessages('es', 'content')).toBeNull()
  })
})

describe('createExtensionLocale', () => {
  it('system preference uses i18n.getMessage and never fetches', async () => {
    const { getMessage } = stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'] })
    await loc.ready
    expect(loc.t('fromChrome')).toBe('Chrome text')
    expect(loc.t('withSubs', ['a', 2])).toBe('subs:a,2')
    expect(getMessage).toHaveBeenLastCalledWith('withSubs', ['a', '2'])
    expect(loc.t('nothing')).toBe('nothing')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('chosen locale: es -> en -> getMessage -> key', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('es') })
    await loc.ready
    expect(loc.t('title')).toBe('Título')
    expect(loc.t('count', [2, 5])).toBe('2 de 5')
    expect(loc.t('onlyEn')).toBe('Only in English')
    expect(loc.t('fromChrome')).toBe('Chrome text')
    expect(loc.t('missing')).toBe('missing')
  })

  it('loads the default locale once when it is the chosen one', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('en') })
    await loc.ready
    expect(loc.t('title')).toBe('Title')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('es 404 falls back to en without throwing', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'de'], storage: memoryStorage('de') })
    await loc.ready
    expect(() => loc.t('title')).not.toThrow()
    expect(loc.t('title')).toBe('Title')
  })

  it('content context without a relay falls back to getMessage', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('es'), context: 'content' })
    await loc.ready
    expect(loc.t('fromChrome')).toBe('Chrome text')
    expect(loc.t('title')).toBe('title')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('content context gets messages through the relay and leaves document lang alone', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('es'), context: 'content' })
    await loc.ready
    expect(loc.t('title')).toBe('Título')
    expect(loc.t('onlyEn')).toBe('Only in English')
    expect(g.browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'locale-flow:messages-batch', locales: ['es', 'en'] })
    expect(document.documentElement.lang).toBe('xx')
    off()
  })

  it('page context sets document lang', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('es') })
    await loc.ready
    expect(document.documentElement.lang).toBe('es')
  })

  it('subscribe fires after the new messages are loaded', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'] })
    await loc.ready
    const seen: string[] = []
    loc.subscribe(() => seen.push(loc.t('title')))
    loc.store.setLocale('es')
    expect(seen).toEqual([])
    await wait(5)
    expect(seen).toEqual(['Título'])
    loc.store.setLocale('system')
    expect(seen).toEqual(['Título', 'title'])
  })

  it('isolates listener errors', async () => {
    stubBrowser()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const loc = createExtensionLocale({ available: ['en', 'es'] })
    await loc.ready
    const ok = vi.fn()
    loc.subscribe(() => {
      throw new Error('boom')
    })
    loc.subscribe(ok)
    loc.store.setLocale('system')
    loc.store.setLocale('es')
    await wait(5)
    expect(ok).toHaveBeenCalled()
    expect(err).toHaveBeenCalled()
  })

  it('switching es -> en -> es quickly ends on es', async () => {
    stubBrowser()
    delays = { es: [20] }
    const loc = createExtensionLocale({ available: ['en', 'es'] })
    await loc.ready
    loc.store.setLocale('es')
    loc.store.setLocale('en')
    loc.store.setLocale('es')
    await wait(40)
    expect(loc.t('title')).toBe('Título')
  })

  it('ignores a late response for a locale that is no longer current', async () => {
    stubBrowser()
    delays = { fr: [30] }
    const loc = createExtensionLocale({ available: ['en', 'es', 'fr'] })
    await loc.ready
    const listener = vi.fn()
    loc.subscribe(listener)
    loc.store.setLocale('fr')
    loc.store.setLocale('es')
    await wait(50)
    expect(loc.t('title')).toBe('Título')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('ready resolves even when everything fails', async () => {
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('es') })
    await expect(loc.ready).resolves.toBeUndefined()
    expect(loc.t('title')).toBe('title')
  })
})

describe('registerLocaleRelay', () => {
  it('answers only locale-flow messages and validates the locale', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    expect(await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'en' })).toEqual({
      type: 'locale-flow:messages:reply',
      messages: files.en,
    })
    expect(await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: '../x' })).toEqual({
      type: 'locale-flow:messages:reply',
      messages: null,
    })
    await expect(g.browser.runtime.sendMessage({ type: 'other' })).rejects.toThrow('Receiving end does not exist')
    off()
    await expect(g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'en' })).rejects.toThrow()
  })

  it('returns a promise when no sendResponse is given', async () => {
    let listener: any
    g.chrome = { runtime: { onMessage: { addListener: (l: any) => (listener = l), removeListener: () => {} }, getURL: (p: string) => p } }
    registerLocaleRelay()
    const result = listener({ type: 'locale-flow:messages', locale: 'es' }, {})
    expect(await result).toEqual({ type: 'locale-flow:messages:reply', messages: files.es })
  })

  it('is a no-op without the extension API', () => {
    expect(() => registerLocaleRelay()()).not.toThrow()
  })
})

describe('fix wave: chrome', () => {
  it('formatMessage does not treat $1$ in $1$UNIT$ as a named placeholder', () => {
    expect(formatMessage({ message: '$1$UNIT$', placeholders: { unit: { content: 'kg' } } }, 5)).toBe('5kg')
    // Chrome refuses to load both messages ("Variable $1$ used but not defined."); a trailing lone $ is
    // dropped as in "end $" (chrome.i18n gives "end ").
    expect(formatMessage({ message: '$2$1$' }, ['a', 'b'])).toBe('ba')
  })

  it('content side ignores a reply that is not the relay shape', async () => {
    const { listeners } = stubBrowser()
    listeners.add((_m: unknown, _s: unknown, send: (r: unknown) => void) => {
      send({ title: { message: 'Foreign' } })
      return true
    })
    expect(await loadMessages('es', 'content')).toBeNull()
  })

  it('content side accepts the wrapped relay reply', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    expect(await loadMessages('es', 'content')).toEqual(files.es)
    off()
  })

  it('an unanswered relay times out to null and ready still resolves', async () => {
    const { listeners } = stubBrowser()
    // Another background listener that claims every message and never answers.
    listeners.add(() => true)
    const loc = createExtensionLocale({
      available: ['en', 'es'], storage: memoryStorage('es'), context: 'content', relayTimeout: 20,
    })
    await expect(loc.ready).resolves.toBeUndefined()
    expect(loc.t('fromChrome')).toBe('Chrome text')
  })

  it('loadMessages content times out after 4 s by default', async () => {
    vi.useFakeTimers()
    try {
      const { listeners } = stubBrowser()
      listeners.add(() => true)
      const result = loadMessages('es', 'content')
      await vi.advanceTimersByTimeAsync(4000)
      expect(await result).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses the API object passed in, without globals', async () => {
    delete g.browser
    delete g.chrome
    Object.defineProperty(globalThis.navigator, 'languages', { value: ['en'], configurable: true })
    const fakeApi = {
      i18n: { getUILanguage: () => 'de', getMessage: () => 'Aus api' },
      runtime: {
        getURL: (path: string) => `chrome-extension://abc/${path}`,
      },
    }
    fetchMock.mockImplementation(async (url: string) => {
      const m = /_locales\/([^/]+)\//.exec(String(url))
      const data = m ? ({ de: { title: { message: 'Titel' } }, en: { title: { message: 'Title' } } } as any)[m[1]] : null
      return { ok: !!data, json: async () => data }
    })
    const loc = createExtensionLocale({ available: ['en', 'de'], api: fakeApi, storage: memoryStorage('system') })
    await loc.ready
    expect(loc.store.getState().locale).toBe('de')
    expect(loc.t('whatever')).toBe('Aus api')
    const messages = await loadMessages('de', 'page', { api: fakeApi })
    expect(messages?.title.message).toBe('Titel')
  })
})

describe('onError', () => {
  it('page: a 404 reports once with locale, context and the status', async () => {
    stubBrowser()
    const onError = vi.fn()
    expect(await loadMessages('de', 'page', { onError })).toBeNull()
    expect(onError).toHaveBeenCalledTimes(1)
    const info = onError.mock.calls[0][0]
    expect(info).toMatchObject({ locale: 'de', context: 'page' })
    expect(info.error.message).toContain('404')
  })

  it('page: the fr example from the spec, through createExtensionLocale', async () => {
    stubBrowser()
    fetchMock.mockImplementation(async () => new Response('nope', { status: 404 }))
    const onError = vi.fn()
    const loc = createExtensionLocale({ available: ['en', 'fr'], storage: memoryStorage('fr'), onError })
    await loc.ready
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ locale: 'fr', context: 'page' }))
    expect(onError.mock.calls.find((c) => c[0].locale === 'fr')![0].error.message).toContain('404')
  })

  it('content: the error text in the relay reply reaches onError', async () => {
    const { listeners } = stubBrowser()
    listeners.add((_m: unknown, _s: unknown, send: (r: unknown) => void) => {
      send({ type: 'locale-flow:messages:reply', messages: null, error: 'HTTP 404' })
      return true
    })
    const onError = vi.fn()
    expect(await loadMessages('es', 'content', { onError })).toBeNull()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0]).toMatchObject({ locale: 'es', context: 'content' })
    expect(onError.mock.calls[0][0].error.message).toBe('HTTP 404')
  })

  it('content: a silent relay reports relay timeout', async () => {
    const { listeners } = stubBrowser()
    listeners.add(() => true)
    const onError = vi.fn()
    expect(await loadMessages('es', 'content', { timeout: 10, onError })).toBeNull()
    expect(onError.mock.calls[0][0].error.message).toBe('relay timeout')
  })

  it('without onError nothing is logged, and a throwing onError does not break the load', async () => {
    stubBrowser()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await loadMessages('de', 'page')).toBeNull()
    expect(await loadMessages('es', 'page', { onError: () => { throw new Error('boom') } })).toEqual(files.es)
    expect(await loadMessages('de', 'page', { onError: () => { throw new Error('boom') } })).toBeNull()
    expect(log).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('the relay puts the failure text in its reply and leaves error out on success', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    expect(await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'de' })).toEqual({
      type: 'locale-flow:messages:reply',
      messages: null,
      error: 'HTTP 404',
    })
    fetchMock.mockImplementation(async () => {
      throw new TypeError('network down')
    })
    const reply = await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'es' })
    expect(reply.error).toBe('TypeError: network down')
    off()
    stubBrowser()
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(files.es), { status: 200 }))
    const off2 = registerLocaleRelay()
    const ok = await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'es' })
    expect('error' in ok).toBe(false)
    off2()
  })

  it('registerLocaleRelay({ api }) without globals uses that api for listener and URLs', async () => {
    delete g.browser
    delete g.chrome
    let listener: any
    const getURL = vi.fn((p: string) => `chrome-extension://abc/${p}`)
    const fakeApi = { runtime: { getURL, onMessage: { addListener: (l: any) => (listener = l), removeListener: vi.fn() } } }
    registerLocaleRelay({ api: fakeApi })
    expect(listener).toBeTypeOf('function')
    const reply = await listener({ type: 'locale-flow:messages', locale: 'es' }, {})
    expect(reply).toEqual({ type: 'locale-flow:messages:reply', messages: files.es })
    expect(getURL).toHaveBeenCalledWith('_locales/es/messages.json')
  })
})

describe('relay batch', () => {
  /** A 0.1.0 background: answers only `locale-flow:messages`, ignores the batch type. */
  function oldRelay(listeners: Set<(...args: any[]) => any>) {
    listeners.add((message: any, _s: unknown, send: (r: unknown) => void) => {
      if (message?.type !== 'locale-flow:messages') return undefined
      const locale = message.locale as string
      send({ type: 'locale-flow:messages:reply', messages: files[locale] ?? null })
      return true
    })
  }

  it('content + new relay: one sendMessage for chosen and default', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    const loc = createExtensionLocale({
      available: ['en', 'fr'], defaultLocale: 'en', storage: memoryStorage('fr'), context: 'content',
    })
    await loc.ready
    expect(g.browser.runtime.sendMessage).toHaveBeenCalledTimes(1)
    expect(g.browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'locale-flow:messages-batch', locales: ['fr', 'en'] })
    expect(loc.t('title')).toBe('Titre')
    expect(loc.t('onlyEn')).toBe('Only in English')
    off()
  })

  it('content + 0.1.0 background: falls back to one message per locale', async () => {
    const { listeners } = stubBrowser()
    oldRelay(listeners)
    const loc = createExtensionLocale({
      available: ['en', 'fr'], defaultLocale: 'en', storage: memoryStorage('fr'), context: 'content',
    })
    await loc.ready
    expect(loc.t('title')).toBe('Titre')
    expect(loc.t('onlyEn')).toBe('Only in English')
    expect(g.browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'locale-flow:messages', locale: 'fr' })
    expect(g.browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'locale-flow:messages', locale: 'en' })
  })

  it('content fallback runs inside the same total timeout', async () => {
    stubBrowser()
    // The batch is dropped after 30 ms (as if the port closed); the 0.1.0 replies never come.
    const sendMessage = g.browser.runtime.sendMessage
    sendMessage.mockImplementation(async (message: any) => {
      if (message.type === 'locale-flow:messages-batch') {
        await wait(30)
        throw new Error('The message port closed before a response was received.')
      }
      return new Promise(() => {})
    })
    const onError = vi.fn()
    vi.useFakeTimers()
    try {
      let settled = false
      const pending = loadMessagesBatch(['fr', 'en'], 'content', { timeout: 80, onError }).then((r) => {
        settled = true
        return r
      })
      // 30 ms for the dropped batch, then the 0.1.0 requests get the 50 ms left, not a fresh 80.
      await vi.advanceTimersByTimeAsync(79)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toBe(true)
      expect(await pending).toEqual({ fr: null, en: null })
    } finally {
      vi.useRealTimers()
    }
    expect(sendMessage).toHaveBeenCalledTimes(3)
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError.mock.calls.map((c) => c[0].error.message)).toEqual(['relay timeout', 'relay timeout'])
  })

  it('content batch reply errors reach onError once per failed locale', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    const onError = vi.fn()
    const result = await loadMessagesBatch(['fr', 'de', 'en', 'fr'], 'content', { onError })
    expect(result).toEqual({ fr: files.fr, de: null, en: files.en })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0]).toMatchObject({ locale: 'de', context: 'content' })
    expect(onError.mock.calls[0][0].error.message).toBe('HTTP 404')
    off()
  })

  it('page batch loads each locale directly', async () => {
    stubBrowser()
    expect(await loadMessagesBatch(['es', 'en'], 'page')).toEqual({ es: files.es, en: files.en })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('background: caches successes per folder, not failures', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    await g.browser.runtime.sendMessage({ type: 'locale-flow:messages-batch', locales: ['fr'] })
    await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'fr' })
    const frCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('_locales/fr/messages.json')).length
    expect(frCalls()).toBe(1)
    const deCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('_locales/de/messages.json')).length
    expect(await g.browser.runtime.sendMessage({ type: 'locale-flow:messages-batch', locales: ['de', 'fr'] })).toEqual({
      type: 'locale-flow:messages-batch:reply',
      messages: { de: null, fr: files.fr },
      errors: { de: 'HTTP 404' },
    })
    await g.browser.runtime.sendMessage({ type: 'locale-flow:messages-batch', locales: ['de'] })
    expect(deCalls()).toBe(2)
    expect(frCalls()).toBe(1)
    off()
  })

  it('background: a 0.1.0 message still gets the 0.1.0 reply', async () => {
    stubBrowser()
    const off = registerLocaleRelay()
    expect(await g.browser.runtime.sendMessage({ type: 'locale-flow:messages', locale: 'fr' })).toEqual({
      type: 'locale-flow:messages:reply',
      messages: files.fr,
    })
    const ok = await g.browser.runtime.sendMessage({ type: 'locale-flow:messages-batch', locales: ['fr'] })
    expect('errors' in ok).toBe(false)
    off()
  })
})

describe('remembered locale for <html lang>', () => {
  const KEY = 'locale-flow:last-locale'
  /** Async storage that answers after a tick. */
  const lateStorage = (value: string) => ({
    get: () => new Promise<string>((resolve) => setTimeout(() => resolve(value), 0)),
    set: () => {},
  })

  let local: { getItem: ReturnType<typeof vi.fn>; setItem: ReturnType<typeof vi.fn> }
  let data: Map<string, string>

  beforeEach(() => {
    // Node's own `localStorage` global shadows happy-dom's here, so stub a plain one.
    data = new Map()
    local = {
      getItem: vi.fn((k: string) => data.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => void data.set(k, String(v))),
    }
    vi.stubGlobal('localStorage', local)
    document.documentElement.removeAttribute('dir')
  })

  it('uses the remembered locale at once, before the storage answers', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'ar')
    const loc = createExtensionLocale({ available: ['en', 'es', 'ar'], storage: lateStorage('ar') })
    expect(document.documentElement.lang).toBe('ar')
    expect(document.documentElement.dir).toBe('rtl')
    await loc.ready
    expect(document.documentElement.lang).toBe('ar')
  })

  it('the real storage wins and updates the remembered locale', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'ar')
    const loc = createExtensionLocale({ available: ['en', 'es', 'ar'], storage: lateStorage('es') })
    expect(document.documentElement.lang).toBe('ar')
    await loc.ready
    expect(document.documentElement.lang).toBe('es')
    expect(document.documentElement.dir).toBe('ltr')
    expect(localStorage.getItem(KEY)).toBe('es')
  })

  it('re-applies the real locale even when the state did not change', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'ar')
    // Nothing saved: the store already resolved to 'en' from the browser, so ready changes no state.
    const loc = createExtensionLocale({ available: ['en', 'es', 'ar'], storage: lateStorage('') })
    expect(document.documentElement.lang).toBe('ar')
    await loc.ready
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem(KEY)).toBe('en')
  })

  it('setLocale while the read is pending updates <html> and the remembered locale before it resolves', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'ar')
    const loc = createExtensionLocale({ available: ['en', 'es', 'ar'], storage: lateStorage('') })
    expect(document.documentElement.lang).toBe('ar')
    // 'system' keeps the state computed from the browser ('en'): nothing changes in the store.
    await loc.setLocale('system')
    expect(document.documentElement.lang).toBe('en')
    expect(document.documentElement.dir).toBe('ltr')
    expect(localStorage.getItem(KEY)).toBe('en')
  })

  it('ignores a remembered locale that is not available, or a localStorage that throws', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'de')
    const a = createExtensionLocale({ available: ['en', 'es'], storage: lateStorage('es') })
    expect(document.documentElement.lang).toBe('xx') // the browser locale is not applied before the read
    await a.ready
    local.getItem.mockImplementation(() => {
      throw new Error('denied')
    })
    local.setItem.mockImplementation(() => {
      throw new Error('denied')
    })
    document.documentElement.lang = 'xx'
    const b = createExtensionLocale({ available: ['en', 'es'], storage: lateStorage('es') })
    expect(document.documentElement.lang).toBe('xx')
    await expect(b.ready).resolves.toBeUndefined()
    expect(document.documentElement.lang).toBe('es')
  })

  it('rememberLocale: false neither reads nor writes the key', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'ar')
    const loc = createExtensionLocale({ available: ['en', 'es', 'ar'], storage: lateStorage('es'), rememberLocale: false })
    expect(document.documentElement.lang).toBe('xx')
    await loc.ready
    expect(localStorage.getItem(KEY)).toBe('ar')
  })

  it('content context does not read or write the key nor touch the document', async () => {
    stubBrowser()
    localStorage.setItem(KEY, 'ar')
    local.setItem.mockClear()
    const loc = createExtensionLocale({ available: ['en', 'es', 'ar'], storage: lateStorage('es'), context: 'content' })
    await loc.ready
    expect(local.getItem).not.toHaveBeenCalled()
    expect(local.setItem).not.toHaveBeenCalled()
    expect(document.documentElement.lang).toBe('xx')
    expect(localStorage.getItem(KEY)).toBe('ar')
  })
})

describe('ExtensionLocale.setLocale', () => {
  it('resolves after the write and the late messages of the new locale', async () => {
    stubBrowser()
    delays = { es: [30] }
    let release!: () => void
    const storage = {
      get: () => null,
      set: () => new Promise<void>((resolve) => (release = resolve)),
    }
    const loc = createExtensionLocale({ available: ['en', 'es'], storage })
    await loc.ready
    let done = false
    const result = loc.setLocale('es').then(() => {
      done = true
    })
    await wait(50)
    expect(loc.t('title')).toBe('Título')
    expect(done).toBe(false) // the write has not settled yet
    release()
    await result
    expect(done).toBe(true)
    expect(loc.store.getState()).toEqual({ locale: 'es', preference: 'es' })
  })

  it('does not resolve before the messages have loaded', async () => {
    stubBrowser()
    delays = { es: [30] }
    const loc = createExtensionLocale({ available: ['en', 'es'] })
    await loc.ready
    let done = false
    const result = loc.setLocale('es').then(() => {
      done = true
    })
    await wait(5)
    expect(done).toBe(false)
    await result
    expect(loc.t('title')).toBe('Título')
  })

  it('resolves when the messages fail, and onError still gets the error', async () => {
    stubBrowser()
    const onError = vi.fn()
    const loc = createExtensionLocale({ available: ['en', 'de'], onError })
    await loc.ready
    await expect(loc.setLocale('de')).resolves.toBeUndefined()
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ locale: 'de', context: 'page' }))
    expect(loc.t('title')).toBe('Title')
  })

  it('resolves when the storage rejects', async () => {
    stubBrowser()
    const storage = { get: () => null, set: () => Promise.reject(new Error('quota')) }
    const loc = createExtensionLocale({ available: ['en', 'es'], storage })
    await loc.ready
    await expect(loc.setLocale('es')).resolves.toBeUndefined()
    expect(loc.t('title')).toBe('Título')
  })

  it('a superseded call still resolves', async () => {
    stubBrowser()
    delays = { fr: [30] }
    const loc = createExtensionLocale({ available: ['en', 'es', 'fr'] })
    await loc.ready
    const first = loc.setLocale('fr')
    const second = loc.setLocale('es')
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined])
    expect(loc.t('title')).toBe('Título')
  })

  it('back to the system value resolves', async () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'], storage: memoryStorage('es') })
    await loc.ready
    await expect(loc.setLocale('system')).resolves.toBeUndefined()
    expect(loc.t('title')).toBe('title')
  })

  it('before ready, waits for the messages of the chosen locale', async () => {
    stubBrowser()
    delays = { es: [20] }
    const storage = { get: () => new Promise<string | null>((r) => setTimeout(() => r(null), 10)), set: () => {} }
    const loc = createExtensionLocale({ available: ['en', 'es'], storage })
    await loc.setLocale('es')
    expect(loc.t('title')).toBe('Título')
  })

  it('throws RangeError synchronously for an unknown value', () => {
    stubBrowser()
    const loc = createExtensionLocale({ available: ['en', 'es'] })
    expect(() => loc.setLocale('xx')).toThrow(RangeError)
  })
})
