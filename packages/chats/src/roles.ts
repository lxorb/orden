import type { Event, FileRef, Message, Poll, Post, Posting, Role, Who } from './types'
import { fileNameOf } from './file-name'

export type Action =
  'read' | 'post' | 'edit-own' | 'delete-own' | 'delete-any' | 'pin' | 'topic' | 'posting' | 'slowmode'
export function may(role: Role | null, action: Action, posting: Posting): boolean {
  if (role === null) return false
  switch (action) {
    case 'read':
      return true
    case 'post':
      return role === 'owner' || (role === 'write' && posting === 'writers')
    case 'edit-own':
    case 'delete-own':
    case 'pin':
    case 'topic':
      return role !== 'read'
    case 'delete-any':
    case 'posting':
    case 'slowmode':
      return role === 'owner'
  }
}
export function actionsOf(event: Event, mine: boolean): Action[] {
  switch (event.kind) {
    case 'post':
    case 'schedule':
    case 'react':
    case 'vote':
      return ['post']
    case 'edit':
      return mine ? ['edit-own'] : []
    case 'delete':
      return [mine ? 'delete-own' : 'delete-any']
    case 'pin':
      return ['pin']
    case 'meta': {
      const actions: Action[] = []
      if (event.topic !== undefined) actions.push('topic')
      if (event.posting !== undefined) actions.push('posting')
      if (event.slowmode !== undefined) actions.push('slowmode')
      return actions
    }
  }
}
export function mayEvent(role: Role | null, event: Event, mine: boolean, posting: Posting): boolean {
  const actions = actionsOf(event, mine)
  return actions.length > 0 && actions.every((action) => may(role, action, posting))
}
export type Judged = 'role' | 'posting' | 'gone' | 'withdraw' | 'withdrawn' | null
const posts = (event: Event) =>
  event.kind === 'post' || event.kind === 'schedule' || event.kind === 'react' || event.kind === 'vote'
export function judged(
  asker: { who: Who; role: Role },
  event: Event,
  target: Message | null,
  posting: Posting,
  withdrawn: boolean,
): Judged {
  if (withdrawn && (!target || target.deleted)) return 'withdrawn'
  if ('target' in event) {
    if (!target) return event.kind !== 'delete' ? 'gone' : may(asker.role, 'delete-own', posting) ? 'withdraw' : 'role'
    if (target.deleted && event.kind !== 'delete') return 'gone'
  }
  if (!mayEvent(asker.role, event, target?.author === asker.who, posting)) {
    return asker.role !== 'read' && posts(event) && posting === 'owner' ? 'posting' : 'role'
  }
  return null
}
const sameFile = (one: FileRef, other: FileRef | undefined) =>
  one.hash === other?.hash &&
  fileNameOf(one.name) === fileNameOf(other.name) &&
  one.size === other.size &&
  one.type === other.type
const samePoll = (one: Poll | undefined, other: Poll | undefined) =>
  one === undefined || other === undefined
    ? one === other
    : one.question === other.question &&
      one.several === other.several &&
      one.ends === other.ends &&
      one.answers.length === other.answers.length &&
      one.answers.every((answer, at) => answer === other.answers[at])
export function samePost(one: Post, other: Post): boolean {
  const files = one.files ?? []
  const others = other.files ?? []
  return (
    one.body === other.body &&
    one.parent === other.parent &&
    one.quote === other.quote &&
    (one.alsoToChat === true) === (other.alsoToChat === true) &&
    files.length === others.length &&
    files.every((file, at) => sameFile(file, others[at])) &&
    samePoll(one.poll, other.poll)
  )
}
