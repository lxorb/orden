import { unawaited } from '@orden/contracts'
import { afterQuiet, eachHanded, heardLinks, method, whenBack, wordSaid } from '../../platform/src/api'
import { keepMoments, laidOut, occurrenceSeen, setMoments, type Todo } from '../../tasks-model/src/api'
import { eachMinute } from '../../ui-controls/src/api'
import { eachShared } from '../../share-sheet/src/api'
import { alarmsHere, type PhoneAlarms } from './alarms'
import { placeOf, planOf, pressesOf, widgetOf, type PhoneHost } from './phone'
import type { Reminders } from './remind.svelte'

function went(host: PhoneHost, link: string, command = ''): void {
  const place = placeOf(link)
  if (place === 'add' || command === 'quick-add') host.add('')
  else if (place) host.go(place)
}
export function followHanded(host: PhoneHost): () => void {
  const shared = eachShared(async (said) => (await import('./share')).askTodo(said, (id) => host.open(id)))
  const ends = [
    heardLinks((link) => went(host, link)),
    eachHanded((asked, word) => {
      went(host, asked.link, asked.command)
      if (asked.tick) host.tick(asked.tick, occurrenceSeen(asked.tickOccurrence))
      if (asked.open) host.open(asked.open)
      shared(word)
    }),
  ]
  return () => {
    for (const end of ends) end()
  }
}
const wordFor = (alarms: PhoneAlarms | undefined) => (alarms?.worded === false ? Promise.resolve('') : wordSaid())
export function followPresses(host: PhoneHost): () => void {
  const alarms = alarmsHere()
  if (!alarms) return () => undefined
  const take = async () => {
    for (const press of pressesOf(await alarms.taken(await wordFor(alarms)))) {
      if (press.act === 'done') host.tick(press.id, press.hash || undefined)
      else if (press.act === 'open') host.open(press.id)
    }
  }
  void take()
  return whenBack(() => void take())
}
export function watchPhone(todos: () => readonly Todo[], today: () => string, reminders: Reminders): () => void {
  const alarms = alarmsHere()
  const widgets = method('widgets')
  if (!alarms && !widgets) return () => undefined
  let planned = ''
  let drawn = ''
  const tell = afterQuiet(() => {
    unawaited(
      wordFor(alarms).then((word) => {
        const held = todos()
        const laid = laidOut(held, Date.now(), reminders.before, setMoments())
        const plan = planOf(laid)
        const shown = widgetOf(held, today())
        if (alarms && plan !== planned) alarms.plan(word, plan)
        if (alarms) keepMoments(laid.set)
        if (widgets && shown !== drawn) widgets(word, shown)
        planned = plan
        drawn = shown
      }),
    )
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
