import { Hono } from 'hono'
import { subprotocol, tokenOf, tokenProtocolOf } from '@orden/rooms'
import { NOT_THERE, SIGNED_OUT } from '@orden/sync-core'
import { deviceAtDoor, type Env, note, now, openDoor, sha256, shutDoor, SIGN_IN } from '../../../sync-server/src/api'
import { askChat, asking, CHAT_AWAY, NO_SUCH_CHAT } from './ask'
import { reachByToken } from './reach'

export const chatDoor = new Hono<{ Bindings: Env }>()
chatDoor.get('/:chat/socket', async (context) => {
  if (context.req.header('upgrade')?.toLowerCase() !== 'websocket') {
    return context.json({ error: 'a chat socket is a websocket' }, 426)
  }
  const offered = context.req.header('sec-websocket-protocol')
  const token = tokenOf(offered) ?? ''
  const chat = context.req.param('chat')
  const login = await sha256(token)
  const { live, reached } = await reachByToken(context.env, login, now(), chat)
  if (!live) return shutDoor(offered, SIGNED_OUT, SIGN_IN)
  if (!reached) return shutDoor(offered, NOT_THERE, NO_SUCH_CHAT)
  const named = deviceAtDoor(offered)
  const answer = await askChat(context.env, chat, 'join', {
    upgrade: 'websocket',
    ...asking(reached, named?.device),
    'x-orden-login': login,
  })
  const opened = openDoor(answer, named?.protocol ?? tokenProtocolOf(offered) ?? subprotocol(token))
  if (opened) return opened
  if (context.env.CHATS) note(`chat ${chat}`, new Error('the chat did not take the socket'), null)
  return context.json({ error: CHAT_AWAY }, 503, { 'retry-after': '1' })
})
