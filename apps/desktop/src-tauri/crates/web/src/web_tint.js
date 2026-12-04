;(function () {
  try {
    const paint = document.createElement('canvas').getContext('2d')
    function said(colour) {
      if (!paint || !colour) return ''
      paint.fillStyle = '#000000'
      paint.fillStyle = colour
      const first = paint.fillStyle
      paint.fillStyle = '#ffffff'
      paint.fillStyle = colour
      return first === paint.fillStyle ? String(first) : ''
    }
    let theme = ''
    const named = document.querySelectorAll('meta[name="theme-color" i]')
    for (let at = 0; at < named.length && !theme; at++) {
      const media = named[at].getAttribute('media')
      if (media && !window.matchMedia(media).matches) continue
      theme = said(named[at].getAttribute('content') || '')
    }
    const top = []
    let pictured = false
    const root = document.documentElement
    const wide = root.clientWidth || window.innerWidth
    const scheme = getComputedStyle(root).colorScheme || ''
    const dark =
      /dark/.test(scheme) && (!/light/.test(scheme) || window.matchMedia('(prefers-color-scheme: dark)').matches)
    const points = [0.08, 0.5, 0.92]
    for (const point of points) {
      let found = ''
      let here = false
      for (
        let one = document.elementFromPoint(Math.round(wide * point), 1);
        one && one.nodeType === 1;
        one = one.parentElement
      ) {
        if (/^(img|video|canvas|iframe|picture|svg|embed|object)$/i.test(one.tagName)) {
          here = true
          break
        }
        const style = getComputedStyle(one)
        if (style.backgroundImage && style.backgroundImage !== 'none') {
          here = true
          break
        }
        const ground = said(style.backgroundColor)
        if (ground.charAt(0) === '#') {
          found = ground
          break
        }
      }
      pictured = pictured || here
      top.push(found || (here ? '' : dark ? '#121212' : '#ffffff'))
    }
    return { theme, top, pictured }
  } catch (error) {
    return { theme: '', top: [], pictured: false }
  }
})()
