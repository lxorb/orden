import { isDeepStrictEqual } from 'node:util'
import { describe, expect, test, vi } from 'vitest'
import * as Y from 'yjs'
import type { PadTrade } from '@orden/sync-core'
import { applied, type Edit } from '@orden/scan/search/replace'
import { type PadDisk, type PadServer, PadSync, type PadText } from './sync'
import { oneAtATime, onePerKey, type Turn } from '../../platform/src/api'

class Account implements PadServer {
  readonly doc = new Y.Doc()
  down = false
  missing = false
  trade(trade: PadTrade) {
    if (this.down) return Promise.reject(new TypeError('offline'))
    if (this.missing) return Promise.resolve(null)
    Y.applyUpdateV2(this.doc, trade.update)
    return Promise.resolve({
      update: Y.encodeStateAsUpdateV2(this.doc, trade.sv),
      sv: Y.encodeStateVector(this.doc),
    })
  }
}
class Pad implements PadText {
  words = ''
  typing: string | null = null
  failing = false
  shown: ((over: string) => boolean) | null = null
  turned(over: string) {
    return Promise.resolve(this.words === over && (this.shown?.(over) ?? true))
  }
  onDisk() {
    return Promise.resolve(this.words)
  }
  arrived(over: string, edits: readonly Edit[]) {
    if (this.failing) return Promise.reject(new Error('the device stopped'))
    if (this.typing !== null) {
      this.words = this.typing
      this.typing = null
      return Promise.resolve(null)
    }
    if (this.words !== over) return Promise.resolve(null)
    this.words = applied(over, edits)
    return Promise.resolve(this.words)
  }
}
function disk(): PadDisk & { held: Map<string, unknown> } {
  const held = new Map<string, unknown>()
  return {
    held,
    read: (key) => Promise.resolve(structuredClone(held.get(key))),
    keep: (changes) => {
      for (const [key, value] of Object.entries(changes)) held.set(key, structuredClone(value))
      return Promise.resolve()
    },
  }
}
const atOnce = () => Promise.resolve()
const now = <T>(_name: string, run: (turn: Turn) => Promise<T>) => run({ write: async (work) => work() })
function device(words = '', kept = disk()) {
  const pad = new Pad()
  pad.words = words
  return { pad, kept, sync: new PadSync(pad, kept, now, (owner) => owner === 'deleted', atOnce) }
}
describe('the file of nobody, once the scratchpad of an account is a note', () => {
  const note = (account: Account) => account.doc.getText('note').toJSON()
  test('hands its words to the note once, and stays empty, wherever the device stops', async () => {
    let steps = 0
    for (let stops = 0; stops === 0 || steps >= stops - 1; stops++) {
      const account = new Account()
      account.doc.getText('note').insert(0, 'milk')
      const desk = device('written signed out')
      steps = 0
      const step = <T>(run: () => Promise<T>) => {
        steps += 1
        return steps === stops ? Promise.reject(new Error('the device stopped')) : run()
      }
      const { pad, kept } = desk
      const cut = new PadSync(
        {
          onDisk: () => step(() => pad.onDisk()),
          arrived: (over, edits) => step(() => pad.arrived(over, edits)),
          turned: (over) => step(() => pad.turned(over)),
        },
        { read: (key) => kept.read(key), keep: (changes) => step(() => kept.keep(changes)) },
        now,
        () => false,
        atOnce,
      )
      await cut.joins('me', account).catch(() => undefined)
      await desk.sync.joins('me', account)
      expect([pad.words, note(account)], `stopped at ${stops}`).toEqual(['', 'milk\n\nwritten signed out\n'])
    }
    expect(steps).toBeGreaterThan(5)
  })
  test('sends what an account had not taken yet, and asks for nothing where nothing waits', async () => {
    const account = new Account()
    const trades = vi.spyOn(account, 'trade')
    const desk = device()
    await desk.sync.joins('me', account)
    expect(trades).not.toHaveBeenCalled()
    await desk.sync.belongsTo(() => 'me')
    desk.pad.words = 'written offline'
    account.down = true
    await expect(desk.sync.exchange('me', account)).rejects.toThrow('offline')
    await expect(desk.sync.joins('me', account)).rejects.toThrow('offline')
    expect(desk.pad.words).toBe('written offline')
    account.down = false
    await desk.sync.joins('me', account)
    expect([desk.pad.words, note(account)]).toEqual(['', 'written offline'])
    trades.mockClear()
    await desk.sync.joins('me', account)
    expect(trades).not.toHaveBeenCalled()
  })
  test('is emptied only once whoever shows it has turned to a note that reads the same', async () => {
    const account = new Account()
    account.doc.getText('note').insert(0, 'milk')
    const desk = device('eggs')
    const asked: string[] = []
    desk.pad.shown = (over) => {
      asked.push(over)
      if (asked.length === 1) desk.pad.words = over + 'bread'
      return asked.length === 5
    }
    await desk.sync.joins('me', account)
    const all = 'milk\n\neggs\nbread'
    expect([desk.pad.words, note(account)]).toEqual([all, all])
    await desk.sync.joins('me', account)
    expect([desk.pad.words, note(account)]).toEqual(['', all])
    expect(asked).toEqual(['milk\n\neggs\n', all, all, all, all])
  })
  test('sends what is typed while the file is emptied, and what was cleared before the note came', async () => {
    const account = new Account()
    const desk = device('milk')
    const { pad } = desk
    const arrived = pad.arrived.bind(pad)
    let typed = false
    pad.arrived = (over, edits) => {
      if (!typed && over && !applied(over, edits)) [typed, pad.typing] = [true, 'milk and eggs']
      return arrived(over, edits)
    }
    await desk.sync.joins('me', account)
    expect([pad.words, note(account)]).toEqual(['', 'milk'])
    await desk.sync.joins('me', account)
    expect([pad.words, note(account)]).toEqual(['', 'milk and eggs'])
    await desk.sync.exchange('me', account)
    pad.words = ''
    await desk.sync.joins('me', account)
    expect([pad.words, note(account)]).toEqual(['', ''])
  })
})
describe('the scratchpad on every device of the account', () => {
  test('reaches a second device', async () => {
    const account = new Account()
    const desk = device('call the bank')
    const phone = device()
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    expect(phone.pad.words).toBe('call the bank')
  })
  test('keeps every word two devices wrote at once', async () => {
    const account = new Account()
    const desk = device('milk\neggs\n')
    const phone = device()
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    desk.pad.words = 'oat milk\neggs\n'
    phone.pad.words = 'milk\neggs\nbutter\n'
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    await desk.sync.exchange('me', account)
    expect(desk.pad.words).toBe('oat milk\neggs\nbutter\n')
    expect(phone.pad.words).toBe(desk.pad.words)
  })
  test('trades once a second from a device, from all its windows together, however fast the news comes', async () => {
    const account = new Account()
    const devices = ['desk', 'phone'].map((name) => {
      const { pad, kept } = device()
      const lock = onePerKey()
      const inTurn = <T>(key: string, run: (turn: Turn) => Promise<T>) => lock(key, () => now(key, run))
      const one = { name, pad, trades: 0, asking: 0, goOn: null as (() => void) | null, ask: (): void => undefined }
      const rest = () => new Promise<void>((over) => (one.goOn = over))
      const server: PadServer = {
        trade: (trade) => {
          one.trades++
          const before = Y.encodeStateAsUpdateV2(account.doc)
          const answer = account.trade(trade)
          if (!isDeepStrictEqual(before, Y.encodeStateAsUpdateV2(account.doc))) {
            for (const other of devices) if (other !== one) other.ask()
          }
          return answer
        },
      }
      const windows = [1, 2].map(() => {
        const sync = new PadSync(pad, kept, inTurn, () => false, rest)
        return oneAtATime(() => sync.exchange('me', server))
      })
      one.ask = () => {
        for (const exchange of windows) {
          one.asking++
          void exchange().finally(() => one.asking--)
        }
      }
      return one
    })
    const aSecond = async () => {
      await vi.waitFor(() => expect(devices.every(({ goOn, asking }) => goOn ?? !asking)).toBe(true), { interval: 1 })
      for (const one of devices) {
        const { goOn } = one
        one.goOn = null
        goOn?.()
      }
    }
    for (let second = 1; second <= 10; second++) {
      for (let word = 0; word < 10; word++) {
        for (const { name, pad, ask } of devices) {
          pad.words += `${name}${String(second)}.${String(word)} `
          ask()
        }
      }
      await aSecond()
      expect(devices.map(({ trades }) => trades)).toEqual([second, second])
    }
    for (let second = 0; second < 20; second++) await aSecond()
    const [desk, phone] = devices
    expect([desk?.asking, phone?.asking]).toEqual([0, 0])
    expect(desk?.pad.words).toBe(phone?.pad.words)
    expect(desk?.pad.words).toMatch(/desk10\.9 /)
    expect(desk?.pad.words).toMatch(/phone10\.9 /)
  })
  test('sends what was written offline once the account answers again', async () => {
    const account = new Account()
    const desk = device('one')
    const phone = device()
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    account.down = true
    desk.pad.words = 'one two'
    await expect(desk.sync.exchange('me', account)).rejects.toThrow('offline')
    phone.pad.words = 'zero one'
    await expect(phone.sync.exchange('me', account)).rejects.toThrow('offline')
    account.down = false
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    await desk.sync.exchange('me', account)
    expect(desk.pad.words).toBe('zero one two')
    expect(phone.pad.words).toBe('zero one two')
  })
  test('keeps both scratchpads when a device that had its own joins', async () => {
    const account = new Account()
    const desk = device('from the desk\n')
    const phone = device('from the phone\n')
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    await desk.sync.exchange('me', account)
    expect(phone.pad.words).toBe('from the desk\n\nfrom the phone\n')
    expect(desk.pad.words).toBe(phone.pad.words)
  })
  test('takes nothing twice when a joining device already says the same', async () => {
    const account = new Account()
    const desk = device('same words\n')
    const phone = device('same words\n')
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    expect(phone.pad.words).toBe('same words\n')
  })
  test('keeps words typed while the account was answering', async () => {
    const account = new Account()
    const desk = device('a')
    const phone = device()
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    phone.pad.words = 'a b'
    await phone.sync.exchange('me', account)
    desk.pad.typing = 'a c'
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    expect(desk.pad.words).toMatch(/^a (b c|c b)$/)
    expect(phone.pad.words).toBe(desk.pad.words)
  })
  test('stays on the device while the account does not know the scratchpad', async () => {
    const account = new Account()
    account.missing = true
    const desk = device('only here')
    await desk.sync.exchange('me', account)
    expect(desk.pad.words).toBe('only here')
    expect(desk.kept.held.has('me')).toBe(false)
    const phone = device('on the phone')
    account.missing = false
    await phone.sync.exchange('me', account)
    await desk.sync.exchange('me', account)
    expect(desk.pad.words).toBe('on the phone\n\nonly here\n')
  })
  test('writes nothing twice when the device stops between keeping and writing', async () => {
    const account = new Account()
    const desk = device('start')
    const phone = device()
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    phone.pad.words = 'start from the phone'
    await phone.sync.exchange('me', account)
    desk.pad.failing = true
    await expect(desk.sync.exchange('me', account)).rejects.toThrow('stopped')
    expect(desk.pad.words).toBe('start')
    desk.pad.failing = false
    desk.pad.words = 'desk: start'
    await desk.sync.exchange('me', account)
    await phone.sync.exchange('me', account)
    expect(desk.pad.words).toBe('desk: start from the phone')
    expect(phone.pad.words).toBe(desk.pad.words)
  })
  test.each([
    ['right after writing', ''],
    ['right after writing over the words of another account', 'their words'],
    ['before writing over the words of another account', 'their words'],
  ])('writes nothing twice when the device stops %s and a word comes before the account', async (when, theirs) => {
    const account = new Account()
    const milk = 'milk\neggs\n'
    await device(milk).sync.exchange('me', account)
    const { pad, kept, sync } = device(theirs)
    if (theirs) await sync.exchange('them', new Account())
    pad.failing = when.startsWith('before')
    const stopped = () => Promise.reject(new Error('the device stopped'))
    const keep: PadDisk['keep'] = (changes) => (pad.words === milk ? stopped() : kept.keep(changes))
    await expect(new PadSync(pad, { ...kept, keep }, now, () => false, atOnce).exchange('me', account)).rejects.toThrow(
      'stopped',
    )
    expect(pad.words).toBe(pad.failing ? theirs : milk)
    const again = device(pad.failing ? theirs : `${milk}butter\n`, kept)
    await again.sync.exchange('me', account)
    expect(again.pad.words).toBe(pad.failing ? milk : `${milk}butter\n`)
  })
  test.each([
    ['while the account answers', false],
    ['after the device stopped before writing', true],
  ])('keeps what another device wrote when the pad is cleared %s', async (_, stops) => {
    const account = new Account()
    const far = device('a long note that stands on both devices since long ago')
    await far.sync.exchange('me', account)
    const desk = device()
    await desk.sync.exchange('me', account)
    far.pad.words = 'milk'
    await far.sync.exchange('me', account)
    desk.pad.typing = stops ? null : ''
    desk.pad.failing = stops
    await desk.sync.exchange('me', account).catch(() => undefined)
    const again = device(stops ? '' : desk.pad.words, desk.kept)
    await again.sync.exchange('me', account)
    expect(again.pad.words).toBe('milk')
  })
  test('keeps the words of an account when those of the one before are cleared while it answers', async () => {
    const theirs = new Account()
    await device('milk\neggs\n').sync.exchange('them', theirs)
    const desk = device('a long note that the account before left standing here')
    await desk.sync.exchange('me', new Account())
    desk.pad.typing = ''
    await desk.sync.exchange('them', theirs)
    expect(desk.pad.words).toBe('milk\neggs\n')
  })
  test('never carries one account’s scratchpad into another', async () => {
    const mine = new Account()
    const theirs = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    const elsewhere = device('their words')
    await elsewhere.sync.exchange('them', theirs)
    await desk.sync.exchange('them', theirs)
    expect(desk.pad.words).toBe('their words')
    await desk.sync.exchange('me', mine)
    expect(desk.pad.words).toBe('my words')
    expect(theirs.doc.getText('note').toJSON()).toBe('their words')
    expect(mine.doc.getText('note').toJSON()).toBe('my words')
  })
  test('carries nothing written just before signing out into the next account', async () => {
    const mine = new Account()
    const theirs = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    desk.pad.words = 'my words\nand a secret'
    await desk.sync.belongsTo(() => null)
    await desk.sync.exchange('them', theirs)
    expect(theirs.doc.getText('note').toJSON()).toBe('')
    expect(desk.pad.words).toBe('')
  })
  test('still carries what was written after signing out', async () => {
    const mine = new Account()
    const theirs = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    await desk.sync.belongsTo(() => null)
    desk.pad.words = 'written signed out'
    await desk.sync.exchange('them', theirs)
    expect(theirs.doc.getText('note').toJSON()).toBe('written signed out')
  })
  test('a word written signed out into the last account’s scratchpad takes none of it to the next', async () => {
    const mine = new Account()
    const theirs = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    desk.pad.words = 'my words\nand one more line'
    await desk.sync.belongsTo(() => 'them')
    expect(desk.pad.words).toBe('')
    await desk.sync.exchange('them', theirs)
    expect(theirs.doc.getText('note').toJSON()).toBe('')
    await desk.sync.exchange('me', mine)
    expect(desk.pad.words).toBe('my words\nand one more line')
  })
  test('a scratchpad the account never took is still that account’s, and kept for it', async () => {
    const mine = new Account()
    const theirs = new Account()
    mine.down = true
    const desk = device()
    await desk.sync.belongsTo(() => 'me')
    desk.pad.words = 'written offline'
    await expect(desk.sync.exchange('me', mine)).rejects.toThrow('offline')
    await desk.sync.exchange('them', theirs)
    expect([desk.pad.words, theirs.doc.getText('note').toJSON()]).toEqual(['', ''])
    mine.down = false
    await desk.sync.exchange('me', mine)
    expect(desk.pad.words).toBe('written offline')
  })
  test('is put away whole when the device stops at any step of it', async () => {
    const mine = new Account()
    const theirs = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    desk.pad.failing = true
    await expect(desk.sync.belongsTo(() => 'them')).rejects.toThrow('stopped')
    desk.pad.failing = false
    expect(desk.pad.words).toBe('my words')
    await desk.sync.exchange('them', theirs)
    expect([desk.pad.words, theirs.doc.getText('note').toJSON()]).toEqual(['', ''])
    await desk.sync.exchange('me', mine)
    expect(desk.pad.words).toBe('my words')
  })
  test('takes nothing of its owner’s words away with what is typed where the hand over stopped', async () => {
    const mine = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    desk.pad.failing = true
    await expect(desk.sync.belongsTo(() => null)).rejects.toThrow('stopped')
    desk.pad.failing = false
    desk.pad.words = 'new'
    await desk.sync.belongsTo(() => null)
    await desk.sync.exchange('me', mine)
    expect(mine.doc.getText('note').toJSON()).toBe('my words\n\nnew\n')
  })
  test('is read by the row of the version before only until this one has written its own', async () => {
    const mine = new Account()
    const desk = device('my words')
    await desk.sync.exchange('me', mine)
    await desk.sync.belongsTo(() => null)
    desk.kept.held.set('last', { owner: 'me', text: '' })
    await desk.sync.belongsTo(() => null)
    await desk.sync.exchange('me', mine)
    expect(desk.pad.words).toBe('my words')
  })
  test('of an account that was deleted stays on the device and goes to the next one', async () => {
    const theirs = new Account()
    const desk = device('words of a deleted account')
    await desk.sync.exchange('deleted', new Account())
    await desk.sync.exchange('them', theirs)
    expect(theirs.doc.getText('note').toJSON()).toBe('words of a deleted account')
  })
  test('has what was typed while the pad was being put away once', async () => {
    const desk = device('eggs')
    await desk.sync.belongsTo(() => 'me')
    desk.pad.typing = 'eggs and ham'
    await desk.sync.belongsTo(() => null)
    expect(desk.pad.words).toBe('')
    await desk.sync.exchange('me', new Account())
    expect(desk.pad.words).toBe('eggs and ham')
  })
})
