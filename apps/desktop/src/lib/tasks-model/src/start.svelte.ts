import { whenPortProvided } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { keep, storedText, whileSeen } from '../../platform/src/api'
import { openTodoDisk } from './disk'
import { followingMoves } from './relink'
import { todoServer } from './server'
import { TodoStore } from './store.svelte'

const LOOK_AGAIN = 60_000
const DEVICE = 'orden:todos-device'
export const todos = new TodoStore({
  openDisk: openTodoDisk,
  now: () => Date.now(),
  channel: (name) => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(name)),
})
function device(): string {
  const held = storedText(DEVICE)
  if (held) return held
  const made = crypto.randomUUID().replace(/-/g, '')
  keep(DEVICE, made)
  return made
}
let started = false
let firstOpened: () => void = () => undefined
const opened = new Promise<void>((done) => (firstOpened = done))
export async function openTodos(): Promise<void> {
  startTodos()
  if (todos.openedFor === undefined) await opened
}
export function startTodos(): void {
  if (started) return
  started = true
  $effect.root(() => {
    $effect(() => {
      const { known, signIn } = account
      void todos
        .opened({
          owner: known?.id ?? null,
          server: known && signIn ? todoServer(signIn) : null,
          device: device(),
        })
        .then(firstOpened)
    })
  })
  whenPortProvided('workspace.view', (view) => view.follow(followingMoves(todos)))
  if (typeof window === 'undefined') return
  whileSeen(() => void todos.exchange(), LOOK_AGAIN)
}
