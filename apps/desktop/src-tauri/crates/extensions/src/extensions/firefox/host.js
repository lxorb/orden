importScripts('/orden/firefox.js')
const LAYER = globalThis.__ordenLayer
const PORT = '__orden'
const early = []
const firstHeard = (path) => (details) => early.push({ path, details })
chrome.runtime.onInstalled.addListener(firstHeard('runtime.onInstalled'))
chrome.runtime.onStartup.addListener(firstHeard('runtime.onStartup'))
function resolve(path) {
  let owner = null
  let at = chrome
  for (const part of path) {
    owner = at
    at = at?.[part]
  }
  return { owner, at }
}
function said(value) {
  try {
    return JSON.parse(JSON.stringify(value ?? null))
  } catch {
    return null
  }
}
const why = (error) => String(error?.message ?? error)
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT || port.sender?.id !== chrome.runtime.id) return
  const heard = new Map()
  const opened = new Map()
  const tell = (message) => {
    try {
      port.postMessage(message)
    } catch {
      // The page has gone; its port says so and every listener with it.
    }
  }
  const closed = (key, error) => {
    opened.delete(key)
    tell({ kind: 'closed', key, ...(error ? { error } : {}) })
  }
  const takes = {
    async call({ id, path, args }) {
      const { owner, at } = resolve(path)
      try {
        if (typeof at !== 'function') throw new Error(`${path.join('.')} is not a function`)
        port.postMessage({ kind: 'answer', id, value: said(await at.apply(owner, args)) })
      } catch (error) {
        tell({ kind: 'answer', id, error: why(error) })
      }
    },
    listen({ key, path, extra }) {
      const { at } = resolve(path)
      if (!at?.addListener || heard.has(key)) return
      const send = (...args) => tell({ kind: 'event', key, args: said(args) })
      try {
        at.addListener(send, ...(extra ?? []))
        heard.set(key, { at, send })
      } catch (error) {
        tell({ kind: 'refused', key, error: why(error) })
      }
      const name = path.join('.')
      for (const one of early.filter((event) => event.path === name)) {
        early.splice(early.indexOf(one), 1)
        send(one.details)
      }
    },
    open({ key, path, args }) {
      try {
        const { owner, at } = resolve(path)
        const one = at.apply(owner, args)
        opened.set(key, one)
        one.onMessage.addListener((message) => tell({ kind: 'port', key, message }))
        one.onDisconnect.addListener(() => closed(key, chrome.runtime.lastError?.message))
      } catch (error) {
        closed(key, why(error))
      }
    },
    post({ key, message }) {
      try {
        opened.get(key)?.postMessage(message)
      } catch (error) {
        closed(key, why(error))
      }
    },
    close({ key }) {
      opened.get(key)?.disconnect()
      opened.delete(key)
    },
    unlisten({ key }) {
      const one = heard.get(key)
      one?.at.removeListener(one.send)
      heard.delete(key)
    },
  }
  port.onMessage.addListener((asked) => void takes[asked.kind]?.(asked))
  port.onDisconnect.addListener(() => {
    for (const one of heard.values()) one.at.removeListener(one.send)
    heard.clear()
    for (const one of opened.values()) one.disconnect()
    opened.clear()
  })
})
let opening = null
function page() {
  opening ??= (async () => {
    const url = chrome.runtime.getURL(LAYER.background)
    const open = chrome.runtime.getContexts
      ? await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
      : []
    if (open.some((one) => one.documentUrl?.split('#')[0] === url)) return
    await chrome.offscreen.createDocument({
      url,
      reasons: ['LOCAL_STORAGE', 'DOM_PARSER', 'BLOBS', 'WORKERS'],
      justification: 'The add-on’s background page.',
    })
  })().finally(() => {
    opening = null
  })
  return opening
}
if (LAYER.background && chrome.offscreen) {
  void page().catch((error) => console.error('The background page did not open:', error))
  chrome.runtime.onStartup.addListener(() => void page().catch(() => undefined))
} else if (LAYER.scripts?.length) {
  globalThis.window = globalThis
  importScripts('/orden/browser-polyfill.js', ...LAYER.scripts.map((one) => `/${one}`))
}
