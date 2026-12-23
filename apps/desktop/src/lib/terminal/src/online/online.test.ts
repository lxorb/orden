import { describe, expect, test } from 'vitest'
import { terminalMark } from '../naming'
import { cityOf, onlineOf } from './calls'
import { isTermTarget } from '@orden/markdown/links'
import { isMadeName, isOnlineTab, termName } from '../../../online-terms/src/api'
import { resumeCommand } from './resume'

describe('an online terminal, told apart', () => {
  test('is a terminal tab whose file is a .term', () => {
    expect(isTermTarget('C:\\Notes\\Build.term')).toBe(true)
    expect(isTermTarget('/notes/Build.TERM')).toBe(true)
    expect(isTermTarget('/notes/Build.md')).toBe(false)
    expect(isTermTarget(null)).toBe(false)
    expect(isOnlineTab({ kind: 'terminal', path: '/n/Terminal.term' })).toBe(true)
    expect(isOnlineTab({ kind: 'terminal', path: null })).toBe(false)
    expect(isOnlineTab({ kind: 'note', path: '/n/Terminal.term' })).toBe(false)
  })
  test('or one not saved yet, whose words name its session', () => {
    const words = '{"v":1,"machine":"m_1","session":"s_1"}\n'
    expect(isOnlineTab({ kind: 'terminal', path: null, doc: words })).toBe(true)
    expect(isOnlineTab({ kind: 'terminal', path: null, doc: '{"shell":"bash"}' })).toBe(false)
    expect(isOnlineTab({ kind: 'note', path: null, doc: words })).toBe(false)
  })
  test('is called by its file, unless that is still the name it was made with', () => {
    expect(termName('Build.term')).toBe('Build')
    expect(isMadeName('Terminal.term')).toBe(true)
    expect(isMadeName('Terminal 2')).toBe(true)
    expect(isMadeName('Terminals')).toBe(false)
    expect(isMadeName('Build.term')).toBe(false)
  })
})
describe('Resume', () => {
  test('types each agent its own continue command', () => {
    expect(resumeCommand('claude')).toBe('claude --continue')
    expect(resumeCommand('codex')).toBe('codex resume --last')
  })
  test('offers nothing for a program with no conversation to pick up', () => {
    expect(resumeCommand('vim')).toBeNull()
    expect(resumeCommand(null)).toBeNull()
  })
})
describe("the account's answer about the machine", () => {
  const month = {
    allowed: true,
    machine: { id: 'm1', state: 'asleep', held: false },
    used: { awakeS: 3600, cpuS: 60, homeBytes: 1e6, egressBytes: 2e6 },
    limit: { awakeS: 72000, cpuS: 36000, homeBytes: 5e9, egressBytes: 2e10 },
    resetAt: 1_793_000_000_000,
  }
  test('reads as the machine and the month', () => {
    const { resetAt, ...rest } = month
    expect(onlineOf(month)).toEqual({
      ...rest,
      machine: { ...rest.machine, host: 'cloudflare', server: null, disk: null },
      resets: resetAt,
    })
  })
  test('with the server under it and its disk', () => {
    const server = {
      type: 'cx43',
      location: 'fsn1',
      cores: 8,
      memoryGb: 16,
      diskGb: 160,
      price: 14.27,
      currency: 'EUR',
    }
    const read = onlineOf({
      ...month,
      machine: { ...month.machine, host: 'hetzner', server, disk: { used: 17e9, total: 160e9 } },
    })?.machine
    expect(read).toEqual({
      id: 'm1',
      state: 'asleep',
      held: false,
      host: 'hetzner',
      server: { ...server, spent: null },
      disk: { used: 17e9, total: 160e9 },
    })
    const unpriced = onlineOf({
      ...month,
      machine: { ...month.machine, host: 'hetzner', server: { ...server, price: null } },
    })?.machine
    expect(unpriced?.server?.price).toBeNull()
    const unplaced = onlineOf({
      ...month,
      machine: { ...month.machine, host: 'hetzner', server: { ...server, location: undefined } },
    })?.machine
    expect(unplaced?.server?.location).toBeNull()
  })
  test('says where a server is by its city', () => {
    expect(cityOf('nbg1')).toBe('Nuremberg')
    expect(cityOf('fsn1')).toBe('Falkenstein')
    expect(cityOf('xyz9')).toBe('xyz9')
  })
  test('with no machine yet', () => {
    expect(onlineOf({ ...month, machine: null })?.machine).toBeNull()
  })
  test('and is nothing when it does not read', () => {
    expect(onlineOf({ ...month, used: { awakeS: '1' } })).toBeNull()
    expect(onlineOf(null)).toBeNull()
    expect(onlineOf({ ...month, machine: { id: 'm1', state: 'flying' } })?.machine).toBeNull()
  })
})
describe('the program in front of an online terminal', () => {
  test('wears the mark its name gives, the shell’s otherwise', () => {
    expect(terminalMark('', 'claude')).toBe('claude')
    expect(terminalMark('', 'codex')).toBe('codex')
    expect(terminalMark('', 'python3')).toBe('python')
    expect(terminalMark('', 'htop')).toBe('shell')
    expect(terminalMark('', null)).toBe('shell')
  })
})
