const began = new Date()
const line = document.createElement('p')
line.className = 'open'
document.querySelector('h1').after(line)
const draw = () => {
  const seconds = Math.round((Date.now() - began) / 1000)
  line.textContent = `Loaded at ${began.toLocaleTimeString('en-GB')}, open for ${seconds} s`
}
draw()
setInterval(draw, 1000)

export const told = new URLSearchParams(location.search).get('told')
const load = Math.random().toString(36).slice(2)
export function tell(what) {
  if (told) fetch('/told', { method: 'POST', body: JSON.stringify({ page: told, load, ...what }) }).catch(() => {})
}
tell({ loaded: true })
