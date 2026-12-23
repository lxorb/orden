import { expect, test } from 'vitest'
import type { Role, Who } from '@orden/chats'
import { grouped, linesOf, listedOf } from './roster'

function listed(members: [who: Who, name: string, role?: Role, presence?: 'active' | 'away'][]) {
  const of = (who: Who) => members.find((one) => one[0] === who)
  return listedOf(
    members.map(([who, name, role = 'write']) => ({ who, name, role })),
    (who) => of(who)?.[1] ?? '',
    (who) => of(who)?.[3] ?? null,
  )
}
test('the members of a chat come by role, the online first and then by name, each group counted', () => {
  const groups = grouped(
    listed([
      ['user:z', 'Zoe'],
      ['user:a', 'anna', 'read'],
      ['user:o', 'Olga', 'owner'],
      ['user:b', 'Bob', 'write', 'away'],
      ['user:c', 'Carl', 'write', 'active'],
      ['program:h', 'Helper'],
    ]),
  )
  expect(linesOf(groups).map((line) => (line.kind === 'group' ? [line.rank, line.count] : line.member.name))).toEqual([
    ['owner', 1],
    'Olga',
    ['member', 4],
    'Carl',
    'Bob',
    'anna',
    'Zoe',
    ['bot', 1],
    'Helper',
  ])
})
test('a filter keeps those whose name holds it, accents and case aside', () => {
  const list = listed([
    ['user:j', 'José Núñez'],
    ['user:m', 'Mia'],
    ['user:k', 'Kai', 'owner'],
  ])
  const kept = (filter: string) => grouped(list, filter).flatMap((group) => group.members.map((one) => one.name))
  expect(['nunez', 'MI', 'nobody', '  '].map(kept)).toEqual([['José Núñez'], ['Mia'], [], ['Kai', 'José Núñez', 'Mia']])
})
