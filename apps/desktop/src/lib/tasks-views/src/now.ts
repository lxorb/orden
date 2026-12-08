import { createSubscriber } from 'svelte/reactivity'
import { momentOf } from '../../tasks-model/src/api'

const MINUTE = 60_000
const turned = createSubscriber((update) => {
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
export function momentNow(): string {
  turned()
  return momentOf()
}
