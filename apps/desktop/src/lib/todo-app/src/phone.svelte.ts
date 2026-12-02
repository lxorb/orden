import { portOf } from '@orden/contracts'
import { afterQuiet, answer, frameWord, heardLinks, method, wordSaid } from '../../platform/src/api'
import type { Todo } from '../../tasks-model/src/api'
import { letGo } from '../../share-sheet/src/api'
import { alarmsHere, type PhoneAlarms } from './alarms'
import { alarmsOf, askedOf, placeOf, pressesOf, widgetOf, type PhoneHost } from './phone'

const KEPT = 'orden:todo-reminders'
function spoken(run: (word: string) => void): void {
  void frameWord().then((word) => (word ? run(word) : void wordSaid().then(run)))
}
function said(alarms: PhoneAlarms | undefined, run: (word: string) => void): void {
  if (alarms && !alarms.worded) run('')
  else spoken(run)
}
function went(host: PhoneHost, link: string, command = ''): void {
  const place = placeOf(link)
  if (place === 'add' || command === 'quick-add') host.add('')
  else if (place) host.go(place)
}
export function followHanded(host: PhoneHost): () => void {
  const hearing = heardLinks((link) => went(host, link))
  const handed = method('handed')
  if (!handed) return hearing
  let gone = false
  let asking = false
  const take = () =>
    spoken((word) => {
      if (gone) return
      const asked = askedOf(handed(word))
      went(host, asked.link, asked.command)
      if (asked.tick) host.tick(asked.tick)
      if (asked.open) host.open(asked.open)
      const shared = asking ? '' : (method('shared')?.(word) ?? '')
      if (!shared) return
      asking = true
      void import('./share')
        .then((one) => one.askTodo(shared, (id) => host.open(id)))
        .catch(() => undefined)
        .finally(() => {
          asking = false
          letGo(word, shared)
          if (method('shared')?.(word)) take()
        })
    })
  answer('__ordenHanded', take)
  take()
  return () => {
    gone = true
    answer('__ordenHanded', undefined)
    hearing()
  }
}
export function followPresses(host: PhoneHost): () => void {
  const alarms = alarmsHere()
  if (!alarms) return () => undefined
  const take = () =>
    said(alarms, (word) => {
      void alarms.taken(word).then((json) => {
        for (const press of pressesOf(json)) {
          if (press.act === 'done') host.tick(press.id)
          else if (press.act === 'open') host.open(press.id)
        }
      })
    })
  const shown = () => {
    if (document.visibilityState === 'visible') take()
  }
  document.addEventListener('visibilitychange', shown)
  take()
  return () => document.removeEventListener('visibilitychange', shown)
}
export class Reminders {
  on = $state(true)
  constructor() {
    const storage = portOf('sync.storage')
    this.on = (storage.ok ? storage.value.text(KEPT) : null) !== 'off'
  }
  set(on: boolean): void {
    this.on = on
    const storage = portOf('sync.storage')
    if (storage.ok) storage.value.keepText(KEPT, on ? 'on' : 'off')
  }
}
export function watchPhone(todos: () => readonly Todo[], today: () => string, reminders: Reminders): () => void {
  const alarms = alarmsHere()
  const widgets = method('widgets')
  if (!alarms && !widgets) return () => undefined
  let planned = ''
  let drawn = ''
  const tell = afterQuiet(() => {
    const held = todos()
    const plan = JSON.stringify({
      reminders: reminders.on ? alarmsOf(held, Date.now()) : [],
      words: { done: 'Done', snooze: 'Snooze', channel: 'Reminders' },
    })
    const shown = widgetOf(held, today())
    if (plan === planned && shown === drawn) return
    said(alarms, (word) => {
      if (alarms && plan !== planned) alarms.plan(word, plan)
      if (widgets && shown !== drawn) widgets(word, shown)
      planned = plan
      drawn = shown
    })
  }, 600)
  const stop = $effect.root(() => {
    $effect(() => {
      const seen = [
        reminders.on,
        today(),
        ...todos().map((one) => [one.id, one.title, one.start, one.deadline, one.done].join('\n')),
      ]
      if (seen.length) tell()
    })
  })
  return () => {
    tell.cancel()
    stop()
  }
}
