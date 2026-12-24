;(function () {
  const HEARD = ['playing', 'timeupdate', 'volumechange', 'pause', 'ended', 'emptied']
  const QUIET = 1e-4
  const { setInterval, clearInterval } = window
  const sounding = new Set()
  const watched = new WeakSet()
  const taps = new WeakMap()
  let told = false
  function tell(on) {
    if (on !== told) dispatchEvent(new CustomEvent('orden-sound', { detail: (told = on) }))
  }
  function put(one, on) {
    if (on) sounding.add(one)
    else sounding.delete(one)
    tell(sounding.size > 0)
  }
  function played({ currentTarget: one }) {
    const live = one.srcObject instanceof MediaStream
    const voiced = live ? one.srcObject.getAudioTracks().length > 0 : one.webkitAudioDecodedByteCount > 0
    put(one, voiced && !one.paused && !one.ended && !one.muted && one.volume > 0)
  }
  function watch(one) {
    if (!(one instanceof HTMLMediaElement) || watched.has(one)) return
    watched.add(one)
    for (const type of HEARD) one.addEventListener(type, played)
  }
  function within(root) {
    root.addEventListener('play', (event) => watch(event.target), true)
  }
  function tapped(context) {
    const tap = context.createAnalyser()
    tap.fftSize = 32768
    const samples = new Float32Array(tap.fftSize)
    let every
    function listen() {
      tap.getFloatTimeDomainData(samples)
      put(
        context,
        samples.some((one) => Math.abs(one) > QUIET),
      )
    }
    function turned() {
      clearInterval(every)
      if (context.state === 'running') every = setInterval(listen, 1000)
      else put(context, false)
    }
    context.addEventListener('statechange', turned)
    turned()
    taps.set(context, tap)
    return tap
  }
  function after(owner, name, then) {
    const engine = owner[name]
    owner[name] = new Proxy(engine, {
      apply(engine, self, args) {
        const answer = Reflect.apply(engine, self, args)
        then(self, args, answer)
        return answer
      },
    })
  }
  within(window)
  after(Element.prototype, 'attachShadow', (_, __, root) => within(root))
  after(HTMLMediaElement.prototype, 'play', watch)
  for (const name of ['connect', 'disconnect'])
    after(AudioNode.prototype, name, (node, [to, ...ends]) => {
      const { context } = node
      if (to instanceof AudioDestinationNode && context instanceof AudioContext)
        node[name](taps.get(context) ?? tapped(context), ...ends)
    })
  addEventListener('pagehide', () => tell(false))
  addEventListener('pageshow', () => tell(sounding.size > 0))
})()
