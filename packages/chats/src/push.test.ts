import { describe, expect, test } from 'vitest'
import { chatPushLinkOf, LONGEST_PUSH_TEXT, pushText } from './push'

const CHAT = 'c_0123456789abcdef0123456789abcdef'
describe('the link a chat push opens', () => {
  test('names the chat, the message, the account it was sent to and the thread of its message', () => {
    const link = `orden-chat://chat/${CHAT}`
    expect(chatPushLinkOf(link)).toEqual({ chat: CHAT })
    expect(chatPushLinkOf(`${link}?message=msg1`)).toEqual({ chat: CHAT, message: 'msg1' })
    const whole = { chat: CHAT, message: 'msg1', as: 'u2', parent: 'msg0' }
    expect(chatPushLinkOf(`${link}?message=msg1&as=u2&parent=msg0`)).toEqual(whole)
    expect(chatPushLinkOf(`${link}?message=msg1&as=a/b`)).toBeNull()
    expect(chatPushLinkOf(`${link}?message=msg1&parent=a/b`)).toBeNull()
  })
  test('is refused for another scheme, another chat id or a message that is not an id', () => {
    expect(chatPushLinkOf(`orden://chat/${CHAT}`)).toBeNull()
    expect(chatPushLinkOf('orden-chat://chat/nope')).toBeNull()
    expect(chatPushLinkOf(`orden-chat://chat/${CHAT}?message=a/b`)).toBeNull()
    expect(chatPushLinkOf(`orden-chat://chat/${CHAT}?message=m?x=1`)).toBeNull()
  })
})
describe('the text a chat push carries', () => {
  test('is one line', () => {
    expect(pushText('  one\n\ntwo\tthree ')).toBe('one two three')
  })
  test('is cut with an ellipsis, and never inside a character', () => {
    const family = '👩‍👩‍👧'
    const cut = pushText(`${'a'.repeat(LONGEST_PUSH_TEXT - 2)}${family}${family}${family}`)
    expect(cut).toBe(`${'a'.repeat(LONGEST_PUSH_TEXT - 2)}${family}…`)
    expect(pushText('a'.repeat(LONGEST_PUSH_TEXT))).toBe('a'.repeat(LONGEST_PUSH_TEXT))
  })
  test('is empty for an empty body', () => {
    expect(pushText(' \n ')).toBe('')
  })
})
