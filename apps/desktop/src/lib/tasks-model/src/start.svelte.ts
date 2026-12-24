import { whenPortProvided } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { whileSeen } from '../../platform/src/api'
import { openTodoDisk } from './disk'
import { followingMoves } from './relink'
import { todoServer } from './server'
import { TodoStore } from './store.svelte'

const LOOK_AGAIN = 60_000
export const todos = new TodoStore({
  openDisk: openTodoDisk,
  now: () => Date.now(),
  channel: (name) => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(name)),
})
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
      const { accountId, signIn } = account
      void todos.opened({ owner: accountId, server: accountId && signIn ? todoServer(signIn) : null }).then(firstOpened)
    })
  })
  whenPortProvided('workspace.view', (view) => view.follow(followingMoves(todos)))
  if (typeof window === 'undefined') return
  whileSeen(() => void todos.exchange(), LOOK_AGAIN)
}
