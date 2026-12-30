import type { Peer } from '@orden/editor'
import type { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { accentColour } from '../../theme/src/api'
import { type Face, faceUrl } from '../../accounts/src/api'
import { isNumber, isRecord, isString, unturned } from '../../platform/src/api'
import type { TheirCursors } from './cursor'
import type { Who } from './door'

interface Someone extends Face {
  key: string
}
export interface Seen {
  people: Someone[]
  mine: number
}
export interface Here {
  id: number
  who: Who
  said: Record<string, unknown>
}
export function relative(text: Y.Text, at: number): unknown {
  return Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, at))
}
const isCount = (value: unknown) => isNumber(value) && Number.isInteger(value) && value >= 0
const isPlace = (value: unknown) => isRecord(value) && isCount(value.client) && isCount(value.clock)
const isPosition = (value: unknown): boolean =>
  isRecord(value) &&
  [value.type, value.item].every((one) => one == null || isPlace(one)) &&
  (value.tname == null || isString(value.tname)) &&
  (value.assoc == null || isNumber(value.assoc))
function absolute(doc: Y.Doc, held: unknown): number | null {
  if (!isPosition(held)) return null
  const found = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(held), doc)
  return found ? found.index : null
}
const LONGEST_NAME = 64
const WORD = /^[\w-]{1,64}$/
function namedIn(value: unknown): Who | null {
  if (!isRecord(value) || !isRecord(value.who)) return null
  if (!isString(value.who.name) || !isString(value.who.accent)) return null
  const { person, id, face } = value.who
  return {
    name: unturned(value.who.name).slice(0, LONGEST_NAME),
    accent: value.who.accent,
    ...(isString(person) ? { person: unturned(person).slice(0, LONGEST_NAME) } : {}),
    ...(isString(id) && WORD.test(id) ? { id } : {}),
    ...(isString(face) && faceUrl(face) ? { face } : {}),
  }
}
function seenIn(here: readonly Here[], mine: Who | null): Seen {
  const self = mine?.id ?? mine?.person
  const people = new Map<string, Someone>()
  let own = 0
  for (const { who } of here) {
    const key = who.id ?? who.person
    if (!key || key === self) {
      own++
      continue
    }
    people.set(key, {
      key,
      name: who.person ?? who.name,
      avatar: who.face ? { s: who.face, l: who.face } : null,
    })
  }
  return { people: [...people.values()], mine: own }
}
export function whoElse(awareness: Awareness, doc: Y.Doc): { here: Here[]; nameOf: (who: Who) => string; seen: Seen } {
  const here: Here[] = []
  for (const [id, state] of awareness.getStates()) {
    if (id === doc.clientID) continue
    const who = namedIn(state)
    if (who && isRecord(state)) here.push({ id, who, said: state })
  }
  const mine = namedIn(awareness.getLocalState())
  const people = new Set(
    [mine, ...here.map((one) => one.who)].map((one) => one?.person).filter((one): one is string => !!one),
  )
  const byPerson = people.size > 1
  return {
    here,
    nameOf: (who) => (byPerson ? who.person : who.name) ?? who.name,
    seen: seenIn(here, mine),
  }
}
export function peersIn(
  awareness: Awareness,
  doc: Y.Doc,
  scheme: 'dark' | 'light',
  theirs: Pick<TheirCursors, 'moving'>,
): { present: number; carets: Peer[]; seen: Seen } {
  const { here, nameOf, seen } = whoElse(awareness, doc)
  const carets: Peer[] = []
  for (const { id, who, said } of theirs.moving(here, 'caret')) {
    if (!isRecord(said.caret)) continue
    const head = absolute(doc, said.caret.head)
    const anchor = absolute(doc, said.caret.anchor)
    if (head === null) continue
    const name = nameOf(who)
    carets.push({
      id,
      name,
      colour: accentColour(who.accent, scheme),
      face: name === who.person ? (faceUrl(who.face) ?? undefined) : undefined,
      head,
      anchor: anchor ?? head,
    })
  }
  return { present: here.length, carets, seen }
}
