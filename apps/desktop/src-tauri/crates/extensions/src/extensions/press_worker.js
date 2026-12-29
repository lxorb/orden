;(async () => {
  const { action, commands, permissions, runtime, tabs } = chrome
  const command = ORDEN_COMMAND
  const pressed = command === null ? action?.onClicked : commands?.onCommand
  if (!pressed?.hasListeners()) return false
  const says = globalThis[ORDEN_SAYS]
  const held = (globalThis[ORDEN_HELD] ??= {
    query: tabs.query.bind(tabs),
    send: tabs.sendMessage.bind(tabs),
    waiting: new Map(),
    asked: 0,
  })
  const address = ORDEN_ADDRESS
  const real = ORDEN_WINDOW === null ? undefined : (await held.query({ windowId: ORDEN_WINDOW }))[0]
  const allowed = (wanted) => permissions.contains(wanted).catch(() => false)
  const named =
    (runtime.getManifest().permissions ?? []).includes('activeTab') ||
    (await allowed({ permissions: ['tabs'] })) ||
    (await allowed({ origins: [address] }))
  const tab = real ?? {
    id: ORDEN_TAB,
    windowId: -1,
    index: 0,
    groupId: -1,
    active: true,
    highlighted: true,
    selected: true,
    pinned: false,
    incognito: false,
    discarded: false,
    autoDiscardable: true,
    frozen: false,
    status: 'complete',
    ...(named ? { url: address } : {}),
  }
  const either = (promise, done) => {
    if (typeof done !== 'function') return promise
    promise.then(done, () => done())
  }
  tabs.query = (info, done) =>
    either(
      info?.active || info?.currentWindow || info?.lastFocusedWindow ? Promise.resolve([tab]) : held.query(info),
      done,
    )
  tabs.sendMessage = (id, message, ...rest) => {
    if (real || id !== tab.id) return held.send(id, message, ...rest)
    const ask = ++held.asked
    const answered = new Promise((resolve, reject) => held.waiting.set(ask, { resolve, reject }))
    says(JSON.stringify({ ask, message }))
    return either(answered, rest.at(-1))
  }
  pressed.dispatch(...(command === null ? [] : [command]), tab)
  return true
})()
