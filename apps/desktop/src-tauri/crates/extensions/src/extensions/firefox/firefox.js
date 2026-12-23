;(function () {
  if (globalThis.__ordenFirefox) return
  globalThis.__ordenFirefox = true
  const chrome = globalThis.chrome
  if (!chrome?.runtime?.id) return
  try {
    delete globalThis.browser
  } catch {
    globalThis.browser = undefined
  }
  const LAYER = globalThis.__ordenLayer ?? {}
  const worker = typeof ServiceWorkerGlobalScope === 'function' && globalThis instanceof ServiceWorkerGlobalScope
  const background = globalThis.__ordenBackground === true
  const page = !worker && !background && globalThis.location?.protocol === 'chrome-extension:'
  const content = !worker && !background && !page
  const full = worker || page
  const DEFAULT_STORE = 'firefox-default'
  const OURS = ['orden/firefox.js', 'orden/browser-polyfill.js']
  const bare = (file) => String(file).replace(/^\//, '')
  const withOurs = (files) => [...new Set([...OURS, ...files.map(bare)])]
  const fileOf = (file) =>
    page ? decodeURIComponent(new URL(String(file), globalThis.location.href).pathname).slice(1) : bare(file)
  const matching = (patterns, url) => {
    let address
    try {
      address = new URL(url)
    } catch {
      return false
    }
    return [].concat(patterns).some((pattern) => {
      if (pattern === '<all_urls>') return /^(https?|wss?|ftp|file|data):$/.test(address.protocol)
      const parts = /^(\*|[a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)$/.exec(String(pattern))
      if (!parts) return false
      const [, scheme, host, path] = parts
      const schemes = scheme === '*' ? ['http:', 'https:', 'ws:', 'wss:'] : [`${scheme}:`]
      if (!schemes.includes(address.protocol)) return false
      const own = host.includes(':') ? address.host : address.hostname
      const name = host.startsWith('*.') ? host.slice(2) : host
      if (host !== '*' && own !== name && !(host.startsWith('*.') && own.endsWith(`.${name}`))) return false
      const glob = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
      return new RegExp(`^${glob}$`).test(address.pathname + address.search)
    })
  }
  if (!background) {
    try {
      const own = Object.getOwnPropertyDescriptor(chrome.runtime, 'lastError')
      Object.defineProperty(chrome.runtime, 'lastError', {
        configurable: true,
        get: () => globalThis.__ordenLastError ?? (own?.get ? own.get.call(chrome.runtime) : own?.value),
      })
    } catch {
      // An engine that will not have it changed says only its own refusals.
    }
  }
  function promised(work) {
    return function (...args) {
      const callback = typeof args[args.length - 1] === 'function' ? args.pop() : null
      const answered = Promise.resolve().then(() => work(...args))
      if (!callback) return answered
      answered.then(callback, (error) => {
        globalThis.__ordenLastError = { message: String(error?.message ?? error) }
        try {
          callback()
        } finally {
          globalThis.__ordenLastError = undefined
        }
      })
      return undefined
    }
  }
  function refused(name) {
    return promised(() => {
      throw new Error(`${name} is not supported in Orden.`)
    })
  }
  function event() {
    const listeners = new Set()
    return {
      addListener: (listener) => void listeners.add(listener),
      removeListener: (listener) => void listeners.delete(listener),
      hasListener: (listener) => listeners.has(listener),
      hasListeners: () => listeners.size > 0,
      fire(...args) {
        for (const listener of [...listeners]) {
          try {
            listener(...args)
          } catch (error) {
            console.error(error)
          }
        }
      },
    }
  }
  function put(on, name, value) {
    if (on && on[name] === undefined) on[name] = value
  }
  function offer(on, works) {
    for (const [name, work] of Object.entries(works)) put(on, name, promised(work))
  }
  const nothing = promised(() => undefined)
  function wrapped(on, name, wrap) {
    const own = on?.[name]
    if (typeof own === 'function') on[name] = wrap(own.bind(on))
  }
  function filtered(on, wrap) {
    if (!on?.addListener) return
    const add = on.addListener.bind(on)
    const remove = on.removeListener.bind(on)
    const has = on.hasListener.bind(on)
    const made = new WeakMap()
    on.addListener = (listener, ...extra) => {
      const one = wrap(listener, extra)
      made.set(listener, one.listener)
      add(one.listener, ...one.extra)
    }
    on.removeListener = (listener) => remove(made.get(listener) ?? listener)
    on.hasListener = (listener) => has(made.get(listener) ?? listener)
  }
  const kept = (area) => ({
    async get(key, fallback) {
      const store = chrome.storage?.[area]
      if (!store) return fallback
      const found = await store.get(key)
      return found[key] ?? fallback
    },
    async set(key, value) {
      await chrome.storage?.[area]?.set({ [key]: value })
    },
  })
  const local = kept('local')
  const session = kept('session')
  const plainName = (name) => String(name).replace(/[^A-Za-z0-9_@]/g, '_')
  if (chrome.i18n?.getMessage && !background) {
    const own = chrome.i18n.getMessage.bind(chrome.i18n)
    chrome.i18n.getMessage = (name, ...rest) => own(plainName(name), ...rest)
  }
  const worded = (value) => {
    if (typeof value === 'string')
      return value.replace(/__MSG_([A-Za-z0-9_@]+)__/g, (said, name) => chrome.i18n?.getMessage?.(name) || said)
    if (Array.isArray(value)) return value.map(worded)
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, worded(one)]))
    return value
  }
  if (LAYER.manifest) chrome.runtime.getManifest = () => worded(LAYER.manifest)
  offer(chrome.runtime, {
    getBrowserInfo: () => ({
      name: 'Firefox',
      vendor: 'Mozilla',
      version: LAYER.firefox ?? '140.0',
      buildID: '20250101000000',
    }),
  })
  if (chrome.extension) put(chrome.extension, 'getURL', (path) => chrome.runtime.getURL(path))
  else chrome.extension = { getURL: (path) => chrome.runtime.getURL(path) }
  if (page) {
    const backgroundPage = () => chrome.extension.getViews?.().find((view) => view.__ordenBackground === true) ?? null
    chrome.extension.getBackgroundPage = backgroundPage
    chrome.runtime.getBackgroundPage = promised(backgroundPage)
  }
  if (content) {
    let target = null
    document.addEventListener('contextmenu', (event) => (target = event.target), true)
    chrome.menus = { getTargetElement: () => target }
    return
  }
  let registered = 0
  put(chrome, 'contentScripts', {
    register: promised(async (options) => {
      const filed = (all) => (all ?? []).filter((one) => one.file).map((one) => bare(one.file))
      const files = filed(options.js)
      if ((options.js ?? []).some((one) => one.code))
        throw new Error('A content script of code is not supported in Orden.')
      const id = `orden-${Date.now()}-${++registered}`
      await chrome.scripting.registerContentScripts([
        {
          id,
          matches: options.matches,
          excludeMatches: options.excludeMatches,
          js: files.length ? withOurs(files) : undefined,
          css: filed(options.css),
          allFrames: options.allFrames,
          matchOriginAsFallback: options.matchAboutBlank,
          runAt: options.runAt,
          persistAcrossSessions: false,
        },
      ])
      return {
        id,
        unregister: promised(() => chrome.scripting.unregisterContentScripts({ ids: [id] })),
      }
    }),
  })
  if (!full) return
  if (chrome.permissions) {
    const FIREFOX_ONLY = new Set([
      'browserSettings',
      'captivePortal',
      'contextualIdentities',
      'dns',
      'find',
      'geckoProfiler',
      'menus.overrideContext',
      'pkcs11',
      'tabHide',
      'telemetry',
      'theme',
      'webRequestBlocking',
      'webRequestFilterResponse',
    ])
    const split = (asked = {}) => {
      const all = asked.permissions ?? []
      const only = all.filter((one) => FIREFOX_ONLY.has(one))
      const rest = {
        ...asked,
        permissions: all.filter((one) => !FIREFOX_ONLY.has(one)).map((one) => (one === 'menus' ? 'contextMenus' : one)),
      }
      return { only, rest }
    }
    for (const name of ['contains', 'request']) {
      wrapped(chrome.permissions, name, (own) =>
        promised((asked) => {
          const { only, rest } = split(asked)
          return only.length ? false : own(rest)
        }),
      )
    }
    wrapped(chrome.permissions, 'remove', (own) => promised(async (asked) => own(split(asked).rest)))
  }
  if (chrome.action) {
    const action = chrome.action
    wrapped(action, 'setIcon', (own) => (details, ...rest) => {
      const paths = typeof details?.path === 'string' ? [details.path] : Object.values(details?.path ?? {})
      if (paths.some((one) => /\.svg(#|$)/i.test(one))) return nothing(...rest)
      return own(details, ...rest)
    })
    put(chrome, 'browserAction', action)
    const asAction = (own) =>
      new Proxy(own, {
        get: (target, name) => {
          if (name in target) return target[name]
          const value = action[name]
          return typeof value === 'function' ? value.bind(action) : value
        },
      })
    const pageAction =
      LAYER.pageAction === 'action'
        ? asAction({
            show: (tabId) => action.enable(tabId),
            hide: (tabId) => action.disable(tabId),
            isShown: ({ tabId }) => action.isEnabled(tabId),
          })
        : {
            show: nothing,
            hide: nothing,
            isShown: promised(() => false),
            setTitle: nothing,
            getTitle: promised(() => ''),
            setIcon: nothing,
            setPopup: nothing,
            getPopup: promised(() => ''),
            onClicked: event(),
          }
    put(chrome, 'pageAction', pageAction)
  }
  if (chrome.contextMenus) {
    const menus = chrome.contextMenus
    const PLACES = { browser_action: 'action', page_action: 'action' }
    const ONLY_FIREFOX = new Set(['tab', 'bookmark', 'tools_menu', 'password', 'inspector'])
    const ours = (pattern) => String(pattern).replace(/^moz-extension:/, 'chrome-extension:')
    const fitted = (properties, creating) => {
      if (!properties || typeof properties !== 'object') return properties
      const out = { ...properties }
      delete out.icons
      delete out.command
      delete out.viewTypes
      if (Array.isArray(out.contexts)) {
        out.contexts = [
          ...new Set(out.contexts.filter((one) => !ONLY_FIREFOX.has(one)).map((one) => PLACES[one] ?? one)),
        ]
        if (!out.contexts.length) Object.assign(out, { visible: false, contexts: ['page'] })
      }
      for (const field of ['documentUrlPatterns', 'targetUrlPatterns']) {
        if (Array.isArray(out[field])) out[field] = out[field].map(ours)
      }
      if (creating && out.type !== 'separator' && !out.title) out.title = String(out.id ?? '…')
      return out
    }
    wrapped(menus, 'create', (own) => (properties, callback) => own(fitted(properties, true), callback))
    wrapped(
      menus,
      'update',
      (own) =>
        (id, properties, ...rest) =>
          own(id, fitted(properties), ...rest),
    )
    filtered(menus.onClicked, (listener, extra) => ({
      listener: (info, tab) => listener({ targetElementId: 1, ...info }, tab),
      extra,
    }))
    put(menus, 'overrideContext', () => undefined)
    put(menus, 'refresh', nothing)
    put(menus, 'onShown', event())
    put(menus, 'onHidden', event())
    put(menus, 'getTargetElement', () => null)
    put(chrome, 'menus', menus)
  }
  const IDENTITIES = '__ordenContainers'
  const COLORS = {
    blue: '#37adff',
    turquoise: '#00c79a',
    green: '#51cd00',
    yellow: '#ffcb00',
    orange: '#ff9f00',
    red: '#ff613d',
    pink: '#ff4bda',
    purple: '#af51f5',
    toolbar: '#7c7c7d',
  }
  const identity = (one) => ({
    ...one,
    colorCode: COLORS[one.color] ?? COLORS.toolbar,
    iconUrl: `resource://usercontext-content/${one.icon}.svg`,
  })
  const FIRST = [
    { cookieStoreId: 'firefox-container-1', name: 'Personal', color: 'blue', icon: 'fingerprint' },
    { cookieStoreId: 'firefox-container-2', name: 'Work', color: 'orange', icon: 'briefcase' },
    { cookieStoreId: 'firefox-container-3', name: 'Banking', color: 'green', icon: 'dollar' },
    { cookieStoreId: 'firefox-container-4', name: 'Shopping', color: 'pink', icon: 'cart' },
  ]
  const identities = async () => [...(await local.get(IDENTITIES, FIRST))]
  const placed = (all, id) => {
    const at = all.findIndex((one) => one.cookieStoreId === id)
    if (at < 0) throw new Error(`Invalid contextual identity: ${id}`)
    return at
  }
  const containers = {
    onCreated: event(),
    onUpdated: event(),
    onRemoved: event(),
    query: promised(async (details = {}) =>
      (await identities())
        .filter((one) => details.name === undefined || one.name === details.name)
        .filter((one) => details.cookieStoreIds === undefined || details.cookieStoreIds.includes(one.cookieStoreId))
        .map(identity),
    ),
    get: promised(async (id) => {
      const all = await identities()
      return identity(all[placed(all, id)])
    }),
    create: promised(async ({ name, color, icon }) => {
      const all = await identities()
      const top = all
        .map((one) => Number(one.cookieStoreId.split('-').pop()) || 0)
        .reduce((high, one) => Math.max(high, one), 0)
      const one = { cookieStoreId: `firefox-container-${top + 1}`, name, color, icon }
      await local.set(IDENTITIES, [...all, one])
      return identity(one)
    }),
    update: promised(async (id, details) => {
      const all = await identities()
      const at = placed(all, id)
      all[at] = { ...all[at], ...details, cookieStoreId: id }
      await local.set(IDENTITIES, all)
      return identity(all[at])
    }),
    remove: promised(async (id) => {
      const all = await identities()
      const [one] = all.splice(placed(all, id), 1)
      await local.set(IDENTITIES, all)
      return identity(one)
    }),
    querySiteAssociations: promised(() => []),
    move: promised(async (ids, position) => {
      const all = await identities()
      const moving = all.filter((one) => [].concat(ids).includes(one.cookieStoreId))
      const rest = all.filter((one) => !moving.includes(one))
      rest.splice(position < 0 ? rest.length : position, 0, ...moving)
      await local.set(IDENTITIES, rest)
    }),
  }
  chrome.storage?.onChanged?.addListener((changes, area) => {
    const change = changes[IDENTITIES]
    if (area !== 'local' || !change) return
    const before = change.oldValue ?? FIRST
    const after = change.newValue ?? FIRST
    const of = (list, id) => list.find((one) => one.cookieStoreId === id)
    for (const one of after) {
      const was = of(before, one.cookieStoreId)
      if (!was) containers.onCreated.fire({ contextualIdentity: identity(one) })
      else if (JSON.stringify(was) !== JSON.stringify(one))
        containers.onUpdated.fire({ contextualIdentity: identity(one) })
    }
    for (const one of before) {
      if (!of(after, one.cookieStoreId)) containers.onRemoved.fire({ contextualIdentity: identity(one) })
    }
  })
  put(chrome, 'contextualIdentities', containers)
  const HIDDEN = '__ordenHidden'
  if (chrome.tabs) {
    const tabs = chrome.tabs
    const hidden = async () => new Set(await session.get(HIDDEN, []))
    const dressed = (tab, gone) =>
      tab && typeof tab === 'object' ? { cookieStoreId: DEFAULT_STORE, hidden: gone.has(tab.id), ...tab } : tab
    const ONLY_FIREFOX = {
      create: ['cookieStoreId', 'openInReaderMode', 'discarded', 'title', 'muted'],
      update: ['loadReplace', 'successorTabId'],
      query: [
        'cookieStoreId',
        'hidden',
        'openerTabId',
        'isArticle',
        'isInReaderMode',
        'attention',
        'camera',
        'microphone',
        'screen',
      ],
    }
    const plain = (name) => (properties) => {
      if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return properties
      const dropped = new Set(ONLY_FIREFOX[name] ?? [])
      return Object.fromEntries(Object.entries(properties).filter(([field]) => !dropped.has(field)))
    }
    wrapped(tabs, 'query', (own) =>
      promised(async (asked = {}) => {
        const { cookieStoreId, hidden: wantHidden, openerTabId } = asked
        if (cookieStoreId !== undefined && ![].concat(cookieStoreId).includes(DEFAULT_STORE)) return []
        const gone = await hidden()
        return (await own(plain('query')(asked)))
          .map((tab) => dressed(tab, gone))
          .filter((tab) => wantHidden === undefined || tab.hidden === wantHidden)
          .filter((tab) => openerTabId === undefined || tab.openerTabId === openerTabId)
      }),
    )
    for (const name of ['get', 'getCurrent', 'create', 'duplicate', 'update', 'move']) {
      wrapped(tabs, name, (own) =>
        promised(async (...args) => {
          const answer = await own(...args.map(plain(name)))
          const gone = await hidden()
          return Array.isArray(answer) ? answer.map((tab) => dressed(tab, gone)) : dressed(answer, gone)
        }),
      )
    }
    offer(tabs, {
      async hide(ids) {
        const list = [].concat(ids)
        await session.set(HIDDEN, [...new Set([...(await hidden()), ...list])])
        return list
      },
      async show(ids) {
        const gone = await hidden()
        for (const id of [].concat(ids)) gone.delete(id)
        await session.set(HIDDEN, [...gone])
      },
      captureTab: (tabId, options) => tabs.captureVisibleTab(undefined, options),
    })
    put(tabs, 'toggleReaderMode', refused('tabs.toggleReaderMode'))
    put(tabs, 'moveInSuccession', nothing)
    put(tabs, 'warmup', nothing)
    filtered(tabs.onUpdated, (listener, [filter]) => ({
      listener: (tabId, change, tab) => {
        if (filter?.tabId !== undefined && filter.tabId !== tabId) return
        if (filter?.windowId !== undefined && filter.windowId !== tab?.windowId) return
        if (filter?.properties && !filter.properties.some((name) => name in change)) return
        if (filter?.urls && !matching(filter.urls, tab?.url)) return
        listener(tabId, change, dressed(tab, new Set()))
      },
      extra: [],
    }))
    for (const name of ['onCreated', 'onActivated', 'onRemoved'])
      filtered(tabs[name], (listener) => ({
        listener: (first, ...rest) => listener(name === 'onCreated' ? dressed(first, new Set()) : first, ...rest),
        extra: [],
      }))
    const orActive = async (tabId) => tabId ?? (await tabs.query({ active: true, currentWindow: true }))[0]?.id
    const into = async (tabId, details = {}) => {
      const target = { tabId: await orActive(tabId) }
      if (details.allFrames) target.allFrames = true
      else if (details.frameId !== undefined) target.frameIds = [details.frameId]
      return target
    }
    const split = (args) =>
      typeof args[0] === 'object' && args[0] !== null ? [undefined, args[0]] : [args[0], args[1]]
    if (chrome.scripting) {
      const styled =
        (name) =>
        async (...args) => {
          const [tabId, details] = split(args)
          await chrome.scripting[name]({
            target: await into(tabId, details),
            ...(details.file ? { files: [fileOf(details.file)] } : { css: details.code }),
            origin: details.cssOrigin === 'user' ? 'USER' : 'AUTHOR',
          })
        }
      offer(tabs, {
        async executeScript(...args) {
          const [tabId, details] = split(args)
          if (details?.code !== undefined)
            throw new Error('Running a string of code in a tab is not supported in Orden.')
          const results = await chrome.scripting.executeScript({
            target: await into(tabId, details),
            files: withOurs([fileOf(details.file)]),
            injectImmediately: details.runAt === 'document_start',
          })
          return results.map((one) => one.result)
        },
        insertCSS: styled('insertCSS'),
        removeCSS: styled('removeCSS'),
      })
      wrapped(chrome.scripting, 'executeScript', (own) => (injection, ...rest) => {
        const files = injection?.files && injection.world !== 'MAIN' ? { files: withOurs(injection.files) } : null
        return own(files ? { ...injection, ...files } : injection, ...rest)
      })
      wrapped(
        chrome.scripting,
        'registerContentScripts',
        (own) =>
          (scripts, ...rest) =>
            own(
              scripts.map((one) => (one.js && one.world !== 'MAIN' ? { ...one, js: withOurs(one.js) } : one)),
              ...rest,
            ),
      )
    }
    const FOUND = 'orden-find'
    const run = async (tabId, args, func) =>
      chrome.scripting.executeScript({ target: { tabId: await orActive(tabId) }, args, func })
    put(chrome, 'find', {
      find: promised(async (query, options = {}) => {
        const args = [String(query), !!options.caseSensitive, !!options.entireWord, FOUND]
        const [done] = await run(options.tabId, args, (asked, cased, whole, name) => {
          const ranges = []
          const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT)
          const escaped = asked.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const pattern = new RegExp(whole ? `\\b${escaped}\\b` : escaped, cased ? 'g' : 'gi')
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const match of node.data.matchAll(pattern)) {
              const range = document.createRange()
              range.setStart(node, match.index)
              range.setEnd(node, match.index + match[0].length)
              ranges.push(range)
            }
          }
          globalThis[`__${name}`] = ranges
          return { count: ranges.length }
        })
        return done?.result ?? { count: 0 }
      }),
      highlightResults: promised(async (options = {}) => {
        await run(options.tabId, [FOUND], (name) => {
          const ranges = globalThis[`__${name}`] ?? []
          if (!globalThis.CSS?.highlights) return
          CSS.highlights.set(name, new Highlight(...ranges))
          if (!document.getElementById(name)) {
            const style = document.createElement('style')
            style.id = name
            style.textContent = `::highlight(${name}) { background: #ffde4a; color: #000 }`
            document.documentElement.append(style)
          }
          ranges[0]?.startContainer.parentElement?.scrollIntoView({ block: 'center' })
        })
      }),
      removeHighlighting: promised(async (tabId) => {
        await run(tabId, [FOUND], (name) => globalThis.CSS?.highlights?.delete(name))
      }),
    })
  }
  if (chrome.sessions) {
    const VALUES = '__ordenSessionValues'
    const values = () => session.get(VALUES, {})
    const keyOf = (kind, id, key) => `${kind}:${id}:${key}`
    for (const kind of ['Tab', 'Window']) {
      offer(chrome.sessions, {
        async [`set${kind}Value`](id, key, value) {
          await session.set(VALUES, { ...(await values()), [keyOf(kind, id, key)]: JSON.stringify(value) })
        },
        async [`get${kind}Value`](id, key) {
          const held = (await values())[keyOf(kind, id, key)]
          return held === undefined ? undefined : JSON.parse(held)
        },
        async [`remove${kind}Value`](id, key) {
          const all = Object.entries(await values()).filter(([one]) => one !== keyOf(kind, id, key))
          await session.set(VALUES, Object.fromEntries(all))
        },
      })
    }
  }
  if (chrome.webRequest) {
    const EVENTS = [
      'onBeforeRequest',
      'onBeforeSendHeaders',
      'onSendHeaders',
      'onHeadersReceived',
      'onAuthRequired',
      'onResponseStarted',
      'onBeforeRedirect',
      'onCompleted',
      'onErrorOccurred',
    ]
    const KINDS = {
      beacon: 'ping',
      imageset: 'image',
      object_subrequest: 'object',
      xml_dtd: 'other',
      xslt: 'other',
      web_manifest: 'other',
      speculative: 'other',
      json: 'other',
    }
    const kinds = (filter) =>
      Array.isArray(filter?.types)
        ? { ...filter, types: [...new Set(filter.types.map((one) => KINDS[one] ?? one))] }
        : filter
    for (const name of EVENTS) {
      filtered(chrome.webRequest[name], (listener, [filter, spec]) => ({
        listener: (details) => void listener(details),
        extra: [
          kinds(filter) ?? { urls: ['<all_urls>'] },
          ...(spec ? [spec.filter((one) => one !== 'blocking' && one !== 'asyncBlocking')] : []),
        ],
      }))
    }
    put(chrome.webRequest, 'filterResponseData', () => {
      throw new Error('webRequest.filterResponseData is not supported in Orden.')
    })
  }
  if (chrome.notifications) {
    wrapped(chrome.notifications, 'create', (own) => (...args) => {
      const at = typeof args[0] === 'string' || args[0] === undefined ? 1 : 0
      const options = args[at]
      if (options && !options.iconUrl)
        args[at] = { ...options, iconUrl: chrome.runtime.getURL(LAYER.icon ?? 'orden/icon.png') }
      if (args[at] && !args[at].type) args[at].type = 'basic'
      return own(...args)
    })
  }
  if (chrome.cookies) {
    for (const name of ['get', 'getAll', 'set', 'remove']) {
      wrapped(chrome.cookies, name, (own) => (details, ...rest) => {
        if (details && typeof details === 'object') {
          details = { ...details }
          if (typeof details.storeId === 'string' && details.storeId.startsWith('firefox-')) delete details.storeId
          delete details.firstPartyDomain
        }
        return own(details, ...rest)
      })
    }
  }
  const SIDEBAR = {
    panel: LAYER.sidebar ? chrome.runtime.getURL(LAYER.sidebar) : '',
    title: LAYER.sidebarTitle ?? '',
  }
  const openSidebar = promised(() =>
    SIDEBAR.panel && chrome.tabs ? chrome.tabs.create({ url: SIDEBAR.panel }).then(() => undefined) : undefined,
  )
  put(chrome, 'sidebarAction', {
    setPanel: promised(
      ({ panel }) => void (SIDEBAR.panel = panel ? new URL(panel, chrome.runtime.getURL('/')).href : ''),
    ),
    getPanel: promised(() => SIDEBAR.panel),
    setTitle: promised(({ title }) => void (SIDEBAR.title = title ?? '')),
    getTitle: promised(() => SIDEBAR.title),
    setIcon: nothing,
    open: openSidebar,
    close: nothing,
    toggle: openSidebar,
    isOpen: promised(() => false),
  })
  put(chrome, 'theme', {
    getCurrent: promised(() => ({ colors: null, images: null, properties: null })),
    update: refused('theme.update'),
    reset: nothing,
    onUpdated: event(),
  })
  put(chrome.commands, 'update', nothing)
  put(chrome.commands, 'reset', nothing)
  if (chrome.search && !chrome.search.search) {
    offer(chrome.search, {
      search: ({ query, tabId, disposition } = {}) => chrome.search.query({ text: query, tabId, disposition }),
      get: () => [],
    })
  }
  put(chrome, 'dns', { resolve: refused('dns.resolve') })
  put(chrome, 'pkcs11', {
    isModuleInstalled: promised(() => false),
    installModule: refused('pkcs11.installModule'),
    uninstallModule: refused('pkcs11.uninstallModule'),
    getModuleSlots: refused('pkcs11.getModuleSlots'),
  })
  put(
    chrome,
    'browserSettings',
    new Proxy(
      {},
      {
        get: (target, name) =>
          typeof name !== 'string'
            ? undefined
            : (target[name] ??= {
                get: promised(() => ({ value: undefined, levelOfControl: 'not_controllable' })),
                set: promised(() => false),
                clear: promised(() => false),
                onChange: event(),
              }),
      },
    ),
  )
  put(chrome, 'captivePortal', {
    getState: promised(() => 'unknown'),
    getLastChecked: promised(() => -1),
    onStateChanged: event(),
    onConnectivityAvailable: event(),
  })
  if (chrome.proxy) put(chrome.proxy, 'onRequest', event())
})()
