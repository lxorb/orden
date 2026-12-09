import { createSubscriber } from 'svelte/reactivity'

const MINUTE = 60_000
export const eachMinute = createSubscriber((update) => {
  let timer: ReturnType<typeof setTimeout>
  const wait = () => {
    timer = setTimeout(turn, MINUTE - (Date.now() % MINUTE))
  }
  const turn = () => {
    update()
    wait()
  }
  wait()
  document.addEventListener('visibilitychange', update)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', update)
  }
})
