import { afterQuiet, answer, frameWord, heardLinks, method, wordSaid } from '../../platform/src/api'
import { keepMoments, laidOut, occurrenceSeen, setMoments, type Todo } from '../../tasks-model/src/api'
import { eachMinute } from '../../ui-controls/src/api'
import { letGo } from '../../share-sheet/src/api'
import { alarmsHere, type PhoneAlarms } from './alarms'
import { askedOf, placeOf, planOf, pressesOf, widgetOf, type PhoneHost } from './phone'
import type { Reminders } from './remind.svelte'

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
      if (asked.tick) host.tick(asked.tick, occurrenceSeen(asked.tickOccurrence))
      if (asked.open) host.open(asked.open)
      const shared = asking ? '' : (method('shared')?.(word) ?? '')
      if (!shared) return
      asking = true
      void letGo(word, shared, async () => (await import('./share')).askTodo(shared, (id) => host.open(id)))
        .finally(() => (asking = false))
        .then(() => {
          if (method('shared')?.(word)) take()
        })
        .catch(() => undefined)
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
          if (press.act === 'done') host.tick(press.id, press.hash || undefined)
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
export function watchPhone(todos: () => readonly Todo[], today: () => string, reminders: Reminders): () => void {
  const alarms = alarmsHere()
  const widgets = method('widgets')
  if (!alarms && !widgets) return () => undefined
  let planned = ''
  let drawn = ''
  const tell = afterQuiet(() => {
    said(alarms, (word) => {
      const held = todos()
      const laid = laidOut(held, Date.now(), reminders.before, setMoments())
      const plan = planOf(laid)
      const shown = widgetOf(held, today())
      if (alarms && plan !== planned) {
        alarms.plan(word, plan)
        keepMoments(laid.set)
      }
      if (widgets && shown !== drawn) widgets(word, shown)
      planned = plan
      drawn = shown
    })
  }, 600)
  const seen = () => {
    eachMinute()
    return [reminders.before, today(), todos()]
  }
  const stop = $effect.root(() => {
    $effect(() => {
      if (seen().length) tell()
    })
  })
  return () => {
    tell.cancel()
    stop()
  }
}
