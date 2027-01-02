;(() => {
  const WAITS = [250, 500, 1000, 2000, 4000, 8000]
  const ANSWERS_WITHIN = 8000
  const STARTS_WITHIN = 60_000
  const TRIES = 'orden:start-tries'
  let started = false
  let missing = false
  let bare = false
  const dressing = new Map()
  let notice = null
  let kept = null
  try {
    kept = sessionStorage
  } catch {
    kept = null
  }
  function say() {
    if (notice) return
    if (kept) kept.removeItem(TRIES)
    notice = document.createElement('div')
    notice.setAttribute('role', 'alert')
    Object.assign(notice.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      background: getComputedStyle(document.documentElement).backgroundColor,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '8px',
      color: 'var(--muted, #878f9d)',
      font: 'var(--text-sm, 12.5px) var(--font-ui, system-ui, sans-serif)',
      colorScheme: document.documentElement.dataset.theme || 'dark',
    })
    const words = document.createElement('span')
    words.textContent = 'Could not load.'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'orden-button is-quiet'
    button.textContent = 'Reload'
    button.addEventListener('click', () => location.reload())
    notice.append(words, button)
    document.body.append(notice)
    addEventListener('online', () => {
      if (!started) location.reload()
    })
  }
  const later = (go, wait) => setTimeout(go, wait)
  function pause(tried, go) {
    if (tried >= WAITS.length) say()
    else later(go, WAITS[tried])
  }
  async function again(tried) {
    if (started) return
    try {
      const signal = AbortSignal.timeout(ANSWERS_WITHIN)
      const page = await fetch(location.pathname + location.search, { cache: 'no-store', signal })
      if (!page.ok) throw new Error(`the page answered ${page.status}`)
      if (started) return
      kept.setItem(TRIES, String(tried + 1))
      location.reload()
    } catch {
      if (!started) pause(tried + 1, () => again(tried + 1))
    }
  }
  function missed() {
    if (started || missing) return
    missing = true
    const tried = kept ? Number(kept.getItem(TRIES)) : WAITS.length
    pause(tried, () => again(tried))
  }
  function dress(link) {
    const tried = dressing.get(link) || 0
    if (tried >= WAITS.length) bare = true
    pause(tried, () => {
      if (!link.isConnected) return
      const next = link.cloneNode()
      dressing.set(next, tried + 1)
      link.replaceWith(next)
    })
  }
  later(() => {
    if (!started && document.querySelector('#app, #link')) say()
  }, STARTS_WITHIN)
  addEventListener('vite:preloadError', missed)
  addEventListener(
    'error',
    (event) => {
      const at = event.target
      if (started && !dressing.has(at)) return
      if (at === window) {
        if (!missing && event.filename.startsWith(location.origin)) say()
      } else if (at instanceof HTMLScriptElement && at.type === 'module') missed()
      else if (at instanceof HTMLLinkElement && at.rel === 'stylesheet') dress(at)
    },
    true,
  )
  new MutationObserver((_seen, watch) => {
    if (!document.querySelector('#app > *, #link > *')) return
    watch.disconnect()
    started = true
    if (kept) kept.removeItem(TRIES)
    if (!notice || bare) return
    notice.remove()
    notice = null
  }).observe(document, { childList: true, subtree: true })
})()
