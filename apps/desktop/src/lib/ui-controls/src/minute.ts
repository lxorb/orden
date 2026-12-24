import { createSubscriber } from 'svelte/reactivity'
import { hear } from '../../ui-kit/src/api'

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
  const unheard = hear(document, { visibilitychange: update })
  return () => {
    clearTimeout(timer)
    unheard()
  }
})
