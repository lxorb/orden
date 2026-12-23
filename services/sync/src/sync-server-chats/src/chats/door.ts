import { Hono } from 'hono'
import { subprotocol, tokenOf, tokenProtocolOf } from '@orden/rooms'
import { deviceOffered, NOT_THERE, type OfferedDevice, SIGNED_OUT } from '@orden/sync-core'
import { now, sha256, note, shutDoor, SIGN_IN, type Env } from '../../../sync-server/src/api'
import { askChat, asking, CHAT_AWAY, NO_SUCH_CHAT } from './ask'
import { reachByToken } from './reach'

const DEVICE = /^[A-Za-z0-9_-]{8,64}$/
function deviceIn(header: string | undefined): OfferedDevice | null {
  const offered = deviceOffered(header)
  return offered && DEVICE.test(offered.device) ? offered : null
}
export const chatDoor = new Hono<{ Bindings: Env }>()
chatDoor.get('/:chat/socket', async (context) => {
  if (context.req.header('upgrade')?.toLowerCase() !== 'websocket') {
    return context.json({ error: 'a chat socket is a websocket' }, 426)
  }
  const offered = context.req.header('sec-websocket-protocol')
  const token = tokenOf(offered) ?? ''
  const chat = context.req.param('chat')
  const { live, reached } = await reachByToken(context.env, await sha256(token), now(), chat)
  if (!live) return shutDoor(offered, SIGNED_OUT, SIGN_IN)
  if (!reached) return shutDoor(offered, NOT_THERE, NO_SUCH_CHAT)
  const named = deviceIn(offered)
  const answer = await askChat(context.env, chat, 'join', {
    upgrade: 'websocket',
    ...asking(reached, named?.device),
    'x-orden-login': await sha256(token),
  })
  if (!answer || (answer.status === 101 && !answer.webSocket)) {
    if (context.env.CHATS) note(`chat ${chat}`, new Error('the chat did not take the socket'), null)
    return context.json({ error: CHAT_AWAY }, 503, { 'retry-after': '1' })
  }
  const headers = new Headers(answer.headers)
  headers.set('sec-websocket-protocol', named?.protocol ?? tokenProtocolOf(offered) ?? subprotocol(token))
  return new Response(answer.body, {
    status: answer.status,
    statusText: answer.statusText,
    headers,
    webSocket: answer.webSocket,
  })
})
