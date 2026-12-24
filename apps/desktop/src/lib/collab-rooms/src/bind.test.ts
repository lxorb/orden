import { describe, expect, test } from 'vitest'
import { EditorState, SharedDoc, type Text } from '@orden/editor'
import { TEXT } from '@orden/rooms'
import * as Y from 'yjs'
import { bind, replace } from './bind'
import { type Base, meeting } from './join'
import { seeded } from '../../../../test/dice'

interface Work {
  covered: number
  calls: number
  characters: number
  whole: number
}
class Device {
  readonly note: SharedDoc
  readonly doc = new Y.Doc()
  readonly text = this.doc.getText(TEXT)
  private unbind: () => void = () => undefined
  private constructor(file: string) {
    this.note = new SharedDoc(file)
  }
  static opening(file: string): Device {
    const device = new Device(file)
    device.doc.transact(() => device.text.insert(0, file), 'room')
    device.arrive(file, { mine: true, theirs: true })
    return device
  }
  static joining(room: Device, file: string, base: Base = { mine: true, theirs: false }): Device {
    const device = new Device(file)
    Y.applyUpdate(device.doc, Y.encodeStateAsUpdate(room.doc), 'room')
    device.arrive(file, base)
    return device
  }
  private arrive(file: string, base: Base) {
    const met = meeting(file, this.text.toJSON(), base)
    if (met.kind === 'apart') throw new Error('this device and the room are apart')
    if (met.kind === 'take') this.note.arrived([met.change])
    else if (met.kind === 'offer') this.doc.transact(() => replace(this.text, met.change), 'here')
    this.unbind = bind(this.note, this.text)
  }
  get words(): string {
    return this.note.text.toString()
  }
  get shared(): string {
    return this.text.toJSON()
  }
  type(at: number, words: string) {
    this.note.edit([{ from: at, to: at, insert: words }])
  }
  watch(): Work {
    const work: Work = { covered: 0, calls: 0, characters: 0, whole: 0 }
    const reported = this.note.onLocal
    this.note.onLocal = (changes) => {
      changes.iterChanges((fromA, toA, fromB, toB) => {
        work.covered += toA - fromA + (toB - fromB)
      })
      reported?.(changes)
    }
    const inserted = this.text.insert.bind(this.text)
    this.text.insert = (at: number, words: string) => {
      work.calls += 1
      work.characters += words.length
      inserted(at, words)
    }
    const removed = this.text.delete.bind(this.text)
    this.text.delete = (at: number, count: number) => {
      work.calls += 1
      work.characters += count
      removed(at, count)
    }
    const asJson = this.text.toJSON.bind(this.text)
    this.text.toJSON = () => {
      work.whole += 1
      return asJson()
    }
    const asString = this.text.toString.bind(this.text)
    this.text.toString = () => {
      work.whole += 1
      return asString()
    }
    const held = Object.getOwnPropertyDescriptor(SharedDoc.prototype, 'text')
    const reading = held?.get?.bind(this.note)
    if (!reading) throw new Error('a shared document with no text to watch')
    Object.defineProperty(this.note, 'text', {
      configurable: true,
      get: () => {
        work.whole += 1
        return reading() as Text
      },
    })
    return work
  }
  cut(from: number, to: number) {
    this.note.edit([{ from, to, insert: '' }])
  }
  updateFor(other: Device): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(other.doc))
  }
  hear(update: Uint8Array) {
    Y.applyUpdate(this.doc, update, 'room')
  }
  close() {
    this.unbind()
  }
}
function exchange(one: Device, two: Device) {
  const forOne = two.updateFor(one)
  const forTwo = one.updateFor(two)
  one.hear(forOne)
  two.hear(forTwo)
}
function pane() {
  return { state: EditorState.create({ doc: '' }), dispatch: () => undefined }
}
describe('a note bound to a room', () => {
  test.each(Array.from({ length: 60 }, (_, seed) => seed + 1))(
    'three devices that write and cut at once, and hear each other in any order, end on one note with every letter written and none that was cut (%i)',
    (seed) => {
      const dice = seeded(seed)
      const file = 'abcdefghijklmnop'
      const one = Device.opening(file)
      const devices = [one, Device.joining(one, file), Device.joining(one, file)]
      const left = new Set(file.split(''))
      for (let step = 0; step < 40; step += 1) {
        const device = dice.pick(devices)
        const at = dice.below(device.words.length + 1)
        const turn = dice.below(4)
        if (turn < 2) {
          const letter = String.fromCharCode(0x4e00 + step)
          device.type(at, letter)
          left.add(letter)
        } else if (turn === 2 && at < device.words.length) {
          left.delete(device.words.charAt(at))
          device.cut(at, at + 1)
        } else device.hear(dice.pick(devices).updateFor(device))
      }
      for (const from of [...devices, ...devices]) for (const to of devices) to.hear(from.updateFor(to))
      expect(one.words.split('').sort()).toEqual([...left].sort())
      for (const device of devices) {
        expect([device.words, device.shared]).toEqual([one.words, one.words])
        device.close()
      }
    },
  )
  test('keeps the words written between two places that were replaced in one go (lxorb/orden-issues#2849)', () => {
    const plan = 'The plan is good\n\nBuy milk and bread\n'
    const one = Device.opening(plan)
    const two = Device.joining(one, plan)
    one.note.replace(plan.replace('plan', 'big plan').replace('bread', 'brown bread'))
    two.cut(plan.indexOf('milk'), plan.indexOf('bread'))
    two.type(plan.indexOf('good'), 'very ')
    exchange(one, two)
    expect(one.words).toBe('The big plan is very good\n\nBuy brown bread\n')
    expect(two.words).toBe(one.words)
    one.close()
    two.close()
  })
  test('undoes what you wrote and never what the other device wrote', () => {
    const one = Device.opening('base\n')
    const two = Device.joining(one, 'base\n')
    one.type(5, 'mine\n')
    two.type(5, 'theirs\n')
    exchange(one, two)
    expect(one.words).toContain('mine')
    expect(one.words).toContain('theirs')
    expect(one.note.undo(pane())).toBe(true)
    expect(one.words).not.toContain('mine')
    expect(one.words).toContain('theirs')
    expect(one.note.undo(pane())).toBe(false)
    one.close()
    two.close()
  })
  test('leaves the note where it is when the binding is undone', () => {
    const one = Device.opening('words\n')
    one.close()
    one.type(6, 'after\n')
    expect(one.words).toBe('words\nafter\n')
    expect(one.shared).toBe('words\n')
  })
})
describe('an edit that lands between the halves of one character', () => {
  const grin = '\u{1f600}'
  const beam = '\u{1f601}'
  function afterwards(words: string, edit: (device: Device) => void) {
    const one = Device.opening(words)
    const two = Device.joining(one, words)
    edit(one)
    exchange(one, two)
    return { note: one.words, room: one.shared, there: two.words }
  }
  test('keeps the character whole and what was typed beside it', () => {
    const held = afterwards(`a${grin}b`, (device) => device.type(2, 'x'))
    expect(held).toEqual({ note: `a${grin}xb`, room: `a${grin}xb`, there: `a${grin}xb` })
  })
  test('takes the whole character when one half of it is deleted', () => {
    expect(afterwards(`a${grin}b`, (device) => device.cut(1, 2))).toEqual({
      note: 'ab',
      room: 'ab',
      there: 'ab',
    })
    expect(afterwards(`a${grin}b`, (device) => device.cut(2, 3))).toEqual({
      note: 'ab',
      room: 'ab',
      there: 'ab',
    })
  })
  test('does not carry half of one that was written', () => {
    const held = afterwards('ab', (device) => device.type(0, '\uD83D'))
    expect(held).toEqual({ note: 'ab', room: 'ab', there: 'ab' })
  })
  test('carries a character changed by its second half alone', () => {
    const held = afterwards(`a${grin}b`, (device) => {
      device.note.edit([{ from: 2, to: 3, insert: beam.slice(1) }])
    })
    expect(held).toEqual({ note: `a${beam}b`, room: `a${beam}b`, there: `a${beam}b` })
  })
})
describe('a keystroke in a note that is in a room', () => {
  function perKeystroke(size: number): Work {
    const words = 'the room settles two versions of one paragraph. '.repeat(Math.ceil(size / 48))
    const device = Device.opening(words.slice(0, size))
    const at = Math.floor(size / 2)
    const work = device.watch()
    for (let round = 0; round < 100; round++) device.type(at + round, 'x')
    device.close()
    return work
  }
  test('costs the keystroke and not the note', () => {
    const small = perKeystroke(2_048)
    const large = perKeystroke(200_000)
    expect(small).toEqual({ covered: 100, calls: 100, characters: 100, whole: 0 })
    expect(large).toEqual(small)
  })
  test('a replacement in many places reads the note at no place as a whole (lxorb/orden-issues#2849)', () => {
    const device = Device.opening('one word. '.repeat(100))
    const work = device.watch()
    device.note.edit(Array.from({ length: 100 }, (_, at) => ({ from: at * 10, to: at * 10 + 3, insert: 'two' })))
    expect(work).toMatchObject({ calls: 200, whole: 0 })
    expect(device.shared).toBe('two word. '.repeat(100))
    device.close()
  })
})
describe('a device meeting the room it joined', () => {
  const roomAhead: Base = { mine: true, theirs: false }
  const deviceAhead: Base = { mine: false, theirs: true }
  const apart: Base = { mine: false, theirs: false }
  const all = (words: string) => ({ from: 0, to: 0, insert: words })
  const second = { from: 4, to: 4, insert: 'two\n' }
  test.each([
    ['has nothing to do when the two agree', 'same', 'same', apart, { kind: 'agreed' }],
    [
      'takes the room’s words for an untouched file',
      'one\n',
      'one\ntwo\n',
      roomAhead,
      { kind: 'take', change: second },
    ],
    ['offers what only the file has', 'one\ntwo\n', 'one\n', deviceAhead, { kind: 'offer', change: second }],
    ['never empties a file', 'words\n', '', roomAhead, { kind: 'offer', change: all('words\n') }],
    ['never empties a room', '', 'words\n', apart, { kind: 'take', change: all('words\n') }],
    ['writes over neither when both have moved', 'shared\nmine\n', 'shared\ntheirs\n', apart, { kind: 'apart' }],
  ])('%s', (_what, here, there, base, met) => {
    expect(meeting(here, there, base)).toEqual(met)
  })
})
