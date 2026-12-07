;(() => {
  const closes = globalThis[ORDEN_CLOSES]
  Reflect.deleteProperty(globalThis, ORDEN_CLOSES)
  if (window !== window.top || location.origin !== ORDEN_ORIGIN) return
  const close = typeof closes === 'function' ? () => closes('') : null
  if (close) window.close = close
  const over = ORDEN_WINDOW,
    want = ORDEN_WANTED
  const tabs = globalThis.chrome && chrome.tabs,
    windows = globalThis.chrome && chrome.windows
  if (!tabs || typeof tabs.query !== 'function') return
  const query = tabs.query.bind(tabs)
  const either = (promise, done) => {
    if (typeof done !== 'function') return promise
    promise.then(
      (value) => done(value),
      () => done(),
    )
  }
  let found, self, sees
  const theTab = () =>
    (found ??=
      over === null
        ? Promise.resolve(null)
        : query({ windowId: over }).then(
            (all) => all[0] ?? null,
            () => null,
          ))
  const mine = () =>
    (self ??= (tabs.getCurrent ? tabs.getCurrent() : Promise.resolve(undefined)).catch(() => undefined))
  const sparing = (remove, own) => (ids, done) =>
    either(
      mine().then((me) => {
        const all = [ids].flat()
        if (!me || !all.includes(own(me))) return remove(ids)
        const rest = all.filter((one) => one !== own(me))
        return Promise.resolve(rest.length ? remove(rest) : undefined).then(close)
      }),
      done,
    )
  if (close && typeof tabs.remove === 'function') tabs.remove = sparing(tabs.remove.bind(tabs), (me) => me.id)
  if (close && windows && typeof windows.remove === 'function')
    windows.remove = sparing(windows.remove.bind(windows), (me) => me.windowId)
  const site = () => {
    try {
      const at = new URL(want)
      return `${at.protocol}//${at.hostname}/*`
    } catch {
      return null
    }
  }
  const asked = (wanted) =>
    chrome.permissions ? chrome.permissions.contains(wanted).catch(() => false) : Promise.resolve(false)
  const seen = () =>
    (sees ??= Promise.all([asked({ permissions: ['tabs'] }), site() ? asked({ origins: [site()] }) : false]).then(
      ([named, hosted]) => named || hosted || (chrome.runtime.getManifest().permissions ?? []).includes('activeTab'),
    ))
  const plain = {
    active: true,
    highlighted: true,
    pinned: false,
    audible: false,
    muted: false,
    discarded: false,
    autoDiscardable: true,
    frozen: false,
    index: 0,
    groupId: -1,
    status: 'complete',
    windowType: 'normal',
    windowId: windows ? windows.WINDOW_ID_CURRENT : -2,
  }
  const pattern = (one) =>
    one === '<all_urls>'
      ? /^(https?|wss?|ftp|file):/
      : new RegExp(
          `^${one
            .split('*')
            .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*')}$`,
        )
  const fits = (rest, url) =>
    Object.entries(rest).every(
      ([key, value]) =>
        value === undefined ||
        (key === 'url'
          ? url !== undefined && [value].flat().some((one) => pattern(one).test(url))
          : key in plain && plain[key] === value),
    )
  const told = (rest) =>
    seen().then((shown) => {
      const url = shown ? want : undefined
      if (!fits(rest, url)) return []
      return [
        {
          active: true,
          highlighted: true,
          selected: true,
          pinned: false,
          discarded: false,
          autoDiscardable: true,
          frozen: false,
          incognito: false,
          index: 0,
          groupId: -1,
          windowId: windows ? windows.WINDOW_ID_NONE : -1,
          status: 'complete',
          ...(url === undefined ? {} : { url }),
        },
      ]
    })
  tabs.query = (info, done) =>
    either(
      info && (info.currentWindow || info.lastFocusedWindow)
        ? theTab().then((one) => {
            const rest = Object.fromEntries(
              Object.entries(info).filter(([key]) => key !== 'currentWindow' && key !== 'lastFocusedWindow'),
            )
            if (one) return query({ ...rest, windowId: one.windowId })
            return over === null && want ? told(rest) : query(info)
          })
        : query(info),
      done,
    )
  if (!windows) return
  const get = windows.get.bind(windows)
  for (const name of ['getCurrent', 'getLastFocused']) {
    if (typeof windows[name] !== 'function') continue
    const current = windows[name].bind(windows)
    windows[name] = (options, done) => {
      if (typeof options === 'function') [done, options] = [options, undefined]
      return either(
        theTab().then((one) => (one ? get(one.windowId, options ?? {}) : current(options ?? {}))),
        done,
      )
    }
  }
})()
