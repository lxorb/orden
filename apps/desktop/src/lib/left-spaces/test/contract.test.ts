import { describe, expect, test } from 'vitest'

const {
  askedOf,
  forgetAccount,
  forgetHome,
  homeOf,
  keepApart,
  keepAsked,
  keepHomes,
  leaveSpaces,
  leftBy,
  leftByAnother,
  leftGone,
  leftMoved,
  meetsByName,
} = await import('../src/api')
describe('the spaces this device left', () => {
  test('are marked with the account that left them, and the first mark stays', () => {
    leaveSpaces('a', ['/s/one', '/s/two'])
    leaveSpaces('b', ['/s/one', '/s/three'])
    expect(leftBy('/s/one')).toBe('a')
    expect(leftBy('/s/three')).toBe('b')
    expect(leftByAnother('/s/one', 'b')).toBe(true)
    expect(leftByAnother('/s/one', 'a')).toBe(false)
    expect(leftByAnother('/s/none', 'a')).toBe(false)
  })
  test('follow a moved folder, drop a gone one, and forget an account’s marks', () => {
    leaveSpaces('a', ['/s/one', '/s/two'])
    leaveSpaces('b', ['/s/one', '/s/three'])
    leftMoved('/s/two', '/s/moved')
    expect(leftBy('/s/two')).toBe(null)
    expect(leftBy('/s/moved')).toBe('a')
    leftGone('/s/moved')
    expect(leftBy('/s/moved')).toBe(null)
    forgetAccount('a')
    expect(leftBy('/s/one')).toBe(null)
    expect(leftBy('/s/three')).toBe('b')
  })
})
describe('the space each folder here was paired with', () => {
  test('is kept for the account that paired it, one folder for each space', () => {
    localStorage.clear()
    keepHomes('a', [{ root: '/h/Team', spaceId: 's1' }])
    expect(homeOf('/h/Team', 'a')).toBe('s1')
    expect(homeOf('/h/Team', 'b')).toBe(null)
    expect(homeOf('/h/Team', null)).toBe(null)
    keepHomes('a', [{ root: '/h/Team 2', spaceId: 's1' }])
    expect(homeOf('/h/Team', 'a')).toBe(null)
    expect(homeOf('/h/Team 2', 'a')).toBe('s1')
  })
  test('is none while the account was told to keep the folder separate, until it has a space of its own', () => {
    localStorage.clear()
    keepHomes('a', [{ root: '/h/Plans', spaceId: 's1' }])
    keepApart('a', ['/h/Plans', '/h/Ideas'])
    const open = () => ['/h/Plans', '/h/Ideas'].map((root) => meetsByName(root, 'a'))
    expect([homeOf('/h/Plans', 'a'), ...open()]).toEqual([null, false, false])
    expect(meetsByName('/h/Plans', 'b')).toBe(true)
    keepHomes('a', [{ root: '/h/Plans', spaceId: 's2' }])
    expect([homeOf('/h/Plans', 'a'), ...open()]).toEqual(['s2', true, false])
  })
  test('is asked for by an id that goes with the folder, leaves it as separate as it was, and ends with the answer (lxorb/orden-issues#3224)', () => {
    localStorage.clear()
    keepApart('a', ['/h/Plans'])
    keepAsked('a', '/h/Plans', 'x1')
    keepAsked('a', '/h/Ideas', 'x2')
    leftMoved('/h/Plans', '/h/Plans 2')
    const roots = ['/h/Plans 2', '/h/Ideas']
    const held = () => roots.map((root) => [askedOf(root, 'a'), homeOf(root, 'a'), meetsByName(root, 'a')])
    expect(held()).toEqual([
      ['x1', null, false],
      ['x2', null, true],
    ])
    expect(askedOf('/h/Ideas', 'b')).toBeUndefined()
    keepHomes('a', [{ root: '/h/Plans 2', spaceId: 'x1' }])
    keepAsked('a', '/h/Ideas', undefined)
    expect(held()).toEqual([
      [undefined, 'x1', true],
      [undefined, null, true],
    ])
  })
  test('is never kept for a folder another account left here', () => {
    localStorage.clear()
    keepHomes('a', [{ root: '/h/Work', spaceId: 's1' }])
    leaveSpaces('a', ['/h/Work'])
    keepHomes('b', [{ root: '/h/Work', spaceId: 's2' }])
    keepApart('b', ['/h/Work'])
    expect([homeOf('/h/Work', 'b'), homeOf('/h/Work', 'a')]).toEqual([null, 's1'])
    expect([meetsByName('/h/Work', 'b'), meetsByName('/h/Work', 'a')]).toEqual([false, true])
  })
  test('follows a renamed folder, goes with a deleted one, and outlives signing out', () => {
    localStorage.clear()
    leaveSpaces('a', ['/h/Team'])
    keepHomes('a', [{ root: '/h/Team', spaceId: 's1' }])
    forgetAccount('a')
    expect(homeOf('/h/Team', 'a')).toBe('s1')
    leftMoved('/h/Team', '/h/Crew')
    expect(homeOf('/h/Team', 'a')).toBe(null)
    expect(homeOf('/h/Crew', 'a')).toBe('s1')
    leftGone('/h/Crew')
    expect(homeOf('/h/Crew', 'a')).toBe(null)
    keepHomes('a', [{ root: '/h/Desk', spaceId: 's3' }])
    forgetHome('/h/Desk')
    expect(homeOf('/h/Desk', 'a')).toBe(null)
  })
})
