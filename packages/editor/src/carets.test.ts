import { describe, expect, test } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  agentsOf,
  caretsAt,
  inkOn,
  outOfSight,
  type Peer,
  peersOf,
  remoteCarets,
  setAgents,
  setPeers,
  sideFor,
} from './carets'

const stateOn = (doc: string): EditorState => EditorState.create({ doc, extensions: [remoteCarets()] })
const withPeers = (doc: string, peers: readonly Peer[]): EditorState =>
  stateOn(doc).update({ effects: setPeers.of(peers) }).state
const MAC: Peer = { id: 1, name: 'Mac', colour: '#3584e4', head: 4, anchor: 4 }
const PHONE: Peer = { id: 2, name: 'iPhone', colour: '#33c7ba', head: 9, anchor: 5 }
const carets = (state: EditorState): number[] => caretsAt(state).map((one) => one.head)
function ranges(state: EditorState): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = []
  for (const given of state.facet(EditorView.decorations))
    if (typeof given !== 'function') given.between(0, state.doc.length, (from, to) => void found.push({ from, to }))
  return found
}
describe('the other people in a note', () => {
  test('are drawn in position order, with a wash over what one of them has selected', () => {
    const state = withPeers('one\ntwo\nthree\n', [PHONE, MAC])
    expect(carets(state)).toEqual([4, 9])
    expect(ranges(state)).toEqual([{ from: 5, to: 9 }])
  })
  test('past the end of the note, are kept inside it, and typing still lands (#542)', () => {
    const far: Peer = { id: 3, name: 'iPad', colour: '#e66100', head: 40, anchor: 38 }
    const state = withPeers('one\n', [far])
    expect(peersOf(state)[0]).toMatchObject({ head: 4, anchor: 4 })
    const typed = state.update({ changes: { from: 4, to: 4, insert: 'XYZ' } }).state
    expect(typed.doc.toString()).toBe('one\nXYZ')
    expect(carets(typed)).toEqual([7])
  })
  test('move along when words are written above them, and not when below', () => {
    const state = withPeers('one\ntwo\nthree\n', [MAC, PHONE])
    const written = [
      { from: 0, insert: 'nought\n' },
      { from: 14, insert: 'four' },
    ]
    const after = state.update({ changes: written }).state
    expect(carets(after)).toEqual([11, 16])
    expect(ranges(after)).toEqual([{ from: 12, to: 16 }])
  })
  test('go one by one', () => {
    const state = withPeers('one\ntwo\nthree\n', [MAC, PHONE])
    const one = state.update({ effects: setPeers.of([MAC]) }).state
    expect([carets(one), ranges(one)]).toEqual([[4], []])
    expect(carets(one.update({ effects: setPeers.of([]) }).state)).toEqual([])
  })
})
describe('the name on a caret', () => {
  test.each([
    [true, 'above', false, false],
    [true, 'above', false, true],
    [true, 'below', true, false],
    [false, 'below', false, false],
    [false, 'below', true, true],
    [true, 'above', true, true],
  ])('%j', (input, wanted, extra, last) => expect(sideFor(input, extra, last)).toEqual(wanted))
  test.each([
    ['#8aa0b8', '#0b0d10'],
    ['#e5b23c', '#0b0d10'],
    ['#5b6b7f', '#ffffff'],
    ['#c01c28', '#ffffff'],
    ['#5b4be0', '#ffffff'],
    ['#fff', '#0b0d10'],
    ['tomato', 'var(--accent-ink)'],
  ])('%j', (input, wanted) => expect(inkOn(input)).toEqual(wanted))
})
describe('an agent in the note', () => {
  const AGENT: Peer = { id: -1, name: 'Claude Code', colour: '#7c6bf5', head: 2, anchor: 2 }
  test('is drawn beside the people in a room, and neither list wipes out the other', () => {
    const state = withPeers('hello world', [MAC])
      .update({ effects: setAgents.of([AGENT]) })
      .state.update({ effects: setPeers.of([MAC, PHONE]) }).state
    expect(peersOf(state)).toEqual([MAC, PHONE])
    expect(agentsOf(state)).toEqual([AGENT])
    expect(carets(state)).toEqual([2, 4, 9])
  })
  test('moves with the words typed before it', () => {
    const state = stateOn('hello world')
      .update({ effects: setAgents.of([AGENT]) })
      .state.update({ changes: { from: 0, insert: '>> ' } }).state
    expect(agentsOf(state)[0]?.head).toBe(5)
    expect(carets(state)).toEqual([5])
  })
  test('and is gone when the app says so', () => {
    const state = stateOn('hello world')
      .update({ effects: setAgents.of([AGENT]) })
      .state.update({ effects: setAgents.of([]) }).state
    expect(carets(state)).toEqual([])
  })
})
const lineAt = (at: number) => {
  const top = Math.floor(at / 10) * 20
  return { top, bottom: top + 20 }
}
const seen = { top: 200, bottom: 400 }
const at = (head: number, name = `at ${head}`) => ({ head, name })
describe('a caret out of sight', () => {
  test('above the page is held at the top, and below it at the foot', () => {
    const held = outOfSight([at(5), at(250), at(105)], lineAt, seen)
    expect(held.above.map((one) => one.head)).toEqual([5])
    expect(held.below.map((one) => one.head)).toEqual([250])
  })
  test('on a line that only just shows is in sight, either way', () => {
    expect(outOfSight([at(90)], lineAt, seen).above).toHaveLength(1)
    expect(outOfSight([at(195)], lineAt, seen)).toEqual({ above: [], below: [] })
    expect(outOfSight([at(200)], lineAt, seen).below).toHaveLength(1)
  })
  test('keeps the order people came in, so a held row does not reshuffle', () => {
    const held = outOfSight([at(300, 'Ada'), at(400, 'Grace'), at(350, 'Lin')], lineAt, seen)
    expect(held.below.map((one) => one.name)).toEqual(['Ada', 'Grace', 'Lin'])
  })
  test('nobody in the note holds nobody', () => {
    expect(outOfSight([], lineAt, seen)).toEqual({ above: [], below: [] })
  })
})
