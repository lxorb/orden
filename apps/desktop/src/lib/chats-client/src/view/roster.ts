import type { Who } from '@orden/chats'
import { folded } from '@orden/chats/search'
import type { Presence } from '../../../accounts/src/api'
import type { ChatMember } from '../shapes'

const RANKS = ['owner', 'member', 'bot'] as const
export type Rank = (typeof RANKS)[number]
export interface Listed {
  who: Who
  name: string
  rank: Rank
  presence: Presence | null
}
export interface Group {
  rank: Rank
  members: Listed[]
}
export type Line = { kind: 'group'; rank: Rank; count: number } | { kind: 'member'; member: Listed }
function rankOf(member: ChatMember): Rank {
  if (member.who.startsWith('program:')) return 'bot'
  return member.role === 'owner' ? 'owner' : 'member'
}
export function listedOf(
  members: readonly ChatMember[],
  name: (who: Who) => string,
  presence: (who: Who) => Presence | null,
): Listed[] {
  return members.map((one) => ({
    who: one.who,
    name: name(one.who),
    rank: rankOf(one),
    presence: presence(one.who),
  }))
}
const ORDER: Record<Presence, number> = { active: 0, away: 1, offline: 2 }
export const standing = (presence: Presence | null | undefined): number => ORDER[presence ?? 'offline']
export function grouped(list: readonly Listed[], filter = ''): Group[] {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
  const wanted = folded(filter.trim())
  const kept = list.filter((one) => folded(one.name).includes(wanted))
  return RANKS.flatMap((rank) => {
    const members = kept
      .filter((one) => one.rank === rank)
      .sort((a, b) => standing(a.presence) - standing(b.presence) || collator.compare(a.name, b.name))
    return members.length ? [{ rank, members }] : []
  })
}
export function linesOf(groups: readonly Group[]): Line[] {
  return groups.flatMap((group): Line[] => [
    { kind: 'group', rank: group.rank, count: group.members.length },
    ...group.members.map((member) => ({ kind: 'member' as const, member })),
  ])
}
