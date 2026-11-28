;(function () {
  const held = globalThis.ordenLock
  if (held) held.off()
  globalThis.ordenLock = undefined
  if (globalThis.ordenLockOn !== true) return
  const WRITES = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
  const KEEPS = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'PageUp',
    'PageDown',
    'Home',
    'End',
    'Tab',
    'Escape',
    'Shift',
    'Control',
    'Alt',
    'Meta',
  ])
  const writes = (at) => at instanceof Element && at.closest(WRITES) !== null
  const stop = (event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  function key(event) {
    if (KEEPS.has(event.key)) return
    const chord = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
    if (chord && ['a', 'c', 'f'].includes(event.key.toLowerCase())) return
    if (event.key === ' ' && !writes(event.target)) return
    stop(event)
  }
  function click(event) {
    if (event.button !== 0) return
    const link = event.target instanceof Element ? event.target.closest('a[href], area[href]') : null
    if (!link) return
    const there = new URL(link.href, location.href)
    const here = new URL(location.href)
    if (there.protocol === 'javascript:') return stop(event)
    if (there.hash && there.href.split('#')[0] === here.href.split('#')[0]) return
    stop(event)
    window.open(there.href, '_blank', 'noopener')
  }
  const heard = [
    ['keydown', key],
    ['keypress', key],
    ['beforeinput', stop],
    ['paste', stop],
    ['cut', stop],
    ['drop', stop],
    ['submit', stop],
    ['click', click],
  ]
  for (const [name, run] of heard) window.addEventListener(name, run, true)
  globalThis.ordenLock = {
    off() {
      for (const [name, run] of heard) window.removeEventListener(name, run, true)
    },
  }
})()
