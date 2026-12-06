interface Viewed {
  innerWidth: number
  innerHeight: number
  addEventListener: (type: 'resize', heard: () => void) => void
  removeEventListener: (type: 'resize', heard: () => void) => void
}
const EVERY = 200
const TRIES = 150
export function whenSized(view: Viewed, then: () => void): void {
  const sized = () => view.innerWidth > 0 && view.innerHeight > 0
  if (sized()) {
    then()
    return
  }
  let tries = 0
  const heard = () => {
    if (!sized()) return
    view.removeEventListener('resize', heard)
    clearInterval(timer)
    then()
  }
  const timer = setInterval(() => {
    heard()
    if (++tries >= TRIES) clearInterval(timer)
  }, EVERY)
  view.addEventListener('resize', heard)
}
