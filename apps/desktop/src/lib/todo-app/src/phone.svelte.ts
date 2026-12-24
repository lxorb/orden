import { sayNotice, unawaited } from '@orden/contracts'
import {
  afterQuiet,
  amend,
  eachHanded,
  heardLinks,
  method,
  oneAtATime,
  quietly,
  stored,
  whenBack,
  wordSaid,
} from '../../platform/src/api'
import { keepMoments, type LaidOut, laidOut, occurrenceSeen, setMoments, type Todo } from '../../tasks-model/src/api'
import { eachMinute } from '../../ui-controls/src/api'
import { eachShared } from '../../share-sheet/src/api'
import { alarmsHere, type PhoneAlarms } from './alarms'
import { placeOf, planOf, pressesOf, widgetOf, type PhoneHost } from './phone'
import type { Reminders } from './remind.svelte'

const REFUSED = 'Reminders could not be set and will not ring'
const TOLD = 'orden:todo-reminders-refused'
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
  const look = () => void take().catch(quietly)
  look()
  return whenBack(look)
}
export function watchPhone(todos: () => readonly Todo[], today: () => string, reminders: Reminders): () => void {
  const alarms = alarmsHere()
  const widgets = method('widgets')
  if (!alarms && !widgets) return () => undefined
  let planned: string | null = ''
  let drawn = ''
  let told = (stored(TOLD) ?? []) as string[]
  const tells = (now: string[]) => amend(TOLD, () => (told = now))
  const hand = async (one: PhoneAlarms, word: string, laid: LaidOut) => {
    const plan = planOf(laid)
    const named = (key: string) => `${key} ${String(reminders.before)}`
    try {
      if (plan !== planned) {
        await one.plan(word, plan)
        tells([])
      }
    } catch (error) {
      if ([...laid.coming, ...laid.late].some(({ key }) => !told.includes(named(key)))) sayNotice(REFUSED)
      tells(laid.asked.map(named))
      planned = null
      quietly(error)
      return
    }
    planned = plan
    keepMoments(laid.set)
  }
  const pass = oneAtATime(async () => {
    const word = await wordFor(alarms)
    if (alarms) await hand(alarms, word, laidOut(todos(), Date.now(), reminders.before, setMoments()))
    const shown = widgetOf(todos(), today())
    if (widgets && shown !== drawn) widgets(word, shown)
    drawn = shown
  })
  const tell = afterQuiet(() => unawaited(pass()), 600)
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
