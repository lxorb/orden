;(function () {
  let told = false
  function heard(event) {
    const bound = globalThis.ordenTyped
    const shortcut = event.type === 'keydown' && (event.ctrlKey || event.metaKey || event.altKey)
    if (told || shortcut || !event.isTrusted || typeof bound !== 'function') return
    told = true
    bound('')
  }
  for (const one of ['keydown', 'beforeinput', 'input', 'paste', 'drop'])
    addEventListener(one, heard, { capture: true, passive: true })
})()
