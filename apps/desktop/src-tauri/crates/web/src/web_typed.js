;(function () {
  const MOVES = /^(Arrow\w+|Page\w+|Home|End|Tab|Escape|Shift| )$/
  let told = false
  function heard(event) {
    const bound = globalThis.ordenTyped
    const writes =
      event.type !== 'keydown' || !(event.ctrlKey || event.metaKey || event.altKey || MOVES.test(event.key))
    if (told || !writes || !event.isTrusted || typeof bound !== 'function') return
    told = true
    bound('')
  }
  for (const one of ['keydown', 'beforeinput', 'input', 'paste', 'drop'])
    addEventListener(one, heard, { capture: true, passive: true })
})()
