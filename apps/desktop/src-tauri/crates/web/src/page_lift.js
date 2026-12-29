;(function () {
  const here = String(Math.random())
  function heard(event) {
    const bound = globalThis.ordenDrag
    if (event.isTrusted && typeof bound === 'function') bound(JSON.stringify([event.type, here]))
  }
  const own = window === top ? ['pointerup', 'dragstart', 'dragenter', 'dragover'] : []
  for (const one of ['pointerdown', ...own]) addEventListener(one, heard, { capture: true, passive: true })
})()
