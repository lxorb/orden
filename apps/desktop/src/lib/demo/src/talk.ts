import { type ChatsDemo, portOf } from '@orden/contracts'
import { EditorView } from '@orden/editor'
import { type Tab, workspace } from '../../workspace/src/api'
import { box, front, phone, rest, shown, tabAt, tabButton, type LoopScene } from './kit'
import { keysOf, type Move, PAUSE, typedAt } from './motion'
import type { Pointer } from './pointer'
import { BASE, LAUNCH, ROOT } from './space'

type Line = readonly [from: string, body: string]
interface Room {
  path: string
  tab: Tab
}
const ME = { id: 'mara', name: 'Mara Lind' }
const OTHERS = [
  { id: 'jonas', name: 'Jonas Weber' },
  { id: 'aiko', name: 'Aiko Tan' },
]
const REPLY = 'Framing this one for the office.'
const CREW: readonly Line[] = [
  ['jonas', 'Shop window is up. Three bikes, one per colour.'],
  ['aiko', 'The orange one stops people. Two asked inside already.'],
  ['mara', 'Opening is Friday 18:00, music at 19:00.'],
  ['jonas', 'I will bring the speakers.'],
]
const RIDE: readonly Line[] = [
  ['jonas', 'Ride test went great. 48 minutes on the river loop.'],
  ['mara', 'And now: launch LAN at mine.'],
]
const T = { open: 1700, composer: 13600, typing: 14100, back: 25600, end: 28400 }
const compose = (text: string) => {
  const field = [...document.querySelectorAll<HTMLElement>('.cm-editor')].find(
    (one) => one.offsetParent && one.closest('form, .composer, footer'),
  )
  const view = field ? EditorView.findFromDOM(field) : null
  if (!view || view.state.doc.toString() === text) return
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
}
export function talkScene(you: Pointer): LoopScene {
  const reply = keysOf(REPLY, 63)
  const sent = T.typing + reply.took + 700
  const picture = `me and the boys\n\n![Five friends standing together](${location.origin}${BASE}demo/peeps/boys.svg)`
  let chats: ChatsDemo | null = null
  let crew: Room | null = null
  let ride: Room | null = null
  let ids: (string | null | undefined)[] = []
  let told = 0
  let staging = false
  const typing = (at: number, who: string) => ({ at, run: (path: string) => chats?.typing(path, who) })
  const say = (at: number, who: string, body: string) => ({
    at,
    run: (path: string) => void ids.push(chats?.say(path, who, body)),
  })
  const react = (at: number, line: number, who: string, emoji: string) => ({
    at,
    run: (path: string) => {
      const id = ids[line]
      if (id) chats?.react(path, id, who, emoji)
    },
  })
  const events = [
    typing(3000, 'aiko'),
    say(5000, 'aiko', picture),
    react(6200, 0, 'jonas', '😂'),
    react(7400, 0, 'mara', '🍕'),
    react(9300, 0, 'jonas', '🔥'),
    typing(10000, 'jonas'),
    say(12000, 'jonas', 'The pizza is load-bearing.'),
    say(sent, 'mara', REPLY),
    react(sent + 1800, 1, 'aiko', '🙌'),
  ]
  const room = async (name: string, lines: readonly Line[], activate: boolean): Promise<Room | null> => {
    if (!chats) return null
    const path = chats.add(`${ROOT}/${LAUNCH}`, name, OTHERS)
    for (const [from, body] of lines) chats.say(path, from, body)
    chats.open(path, { activate })
    return { path, tab: await tabAt(path) }
  }
  const restage = async () => {
    staging = true
    told = 0
    ids = []
    try {
      const old = ride
      ride = await room('Ride test', RIDE, false)
      if (old) workspace.closeEach([old.tab.id])
      front(crew?.tab)
    } finally {
      staging = false
    }
  }
  const composer = box('.cm-editor .cm-content')
  const moves: readonly Move[] = [
    { at: 0, to: rest },
    ...(phone() ? [] : [{ at: T.open - PAUSE, to: tabButton(() => ride?.tab ?? null), press: true }]),
    { at: T.open + 1400, to: rest },
    { at: T.composer - 1200, to: rest },
    { at: T.composer - PAUSE, to: composer, press: true },
    { at: sent - 1300, to: composer },
    { at: sent - PAUSE, to: box('button[aria-label="Send"]'), press: true },
    { at: sent + 1400, to: rest },
    { at: T.back - 1500, to: rest },
    ...(phone() ? [] : [{ at: T.back - PAUSE, to: tabButton(() => crew?.tab ?? null), press: true }]),
    { at: T.back + 1300, to: rest },
  ]
  return {
    period: T.end,
    ready: async () => {
      const port = portOf('chats.demo')
      if (!port.ok) return
      chats = await port.value.stage(ME)
      crew = await room('Shop crew', CREW, true)
      await restage()
    },
    tick: (ms) => {
      const inside = ms >= T.open && ms < T.back
      if (!staging) front((inside ? ride : crew)?.tab)
      if (ms >= T.back + 900 && told > 0 && !staging) void restage()
      shown(you, ms, moves)
      if (!inside || !ride || staging) return
      compose(ms < T.typing || ms >= sent ? '' : typedAt(reply, ms - T.typing))
      for (let next = events[told]; next && next.at <= ms; next = events[told]) {
        told += 1
        next.run(ride.path)
      }
    },
  }
}
