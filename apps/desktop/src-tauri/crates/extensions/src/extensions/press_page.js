new Promise((done) => {
  const said = chrome.runtime.onMessage.dispatch(ORDEN_MESSAGE, { id: chrome.runtime.id }, done)
  const results = said?.results ?? []
  const later = results.find((one) => typeof one?.then === 'function')
  if (later) later.then(done, () => done())
  else if (!results.includes(true)) done()
}).then((answer) => answer ?? null)
