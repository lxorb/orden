import { Hono } from 'hono'
import { tokenOf } from '@orden/rooms'
import { ASKED_WRONG, SIGNED_OUT } from '@orden/sync-core'
import {
  deviceAtDoor,
  deviceName,
  type Env,
  note,
  now,
  openDoor,
  sha256,
  shutDoor,
  SIGN_IN,
} from '../../../sync-server/src/api'
import { askMachine } from './ask'
import { whyNotWake } from './gate'
import { DOOR, reachedOf, type Row, WHO } from './reach'
import { refusedSocket } from './refuse'
import { serviceOf } from './service'

export const NOT_FOUND = 'not found'
const AWAY = 'the machine is not answering - try again'
export const onlineDoor = new Hono<{ Bindings: Env }>()
onlineDoor.get('/:term/socket', async (context) => {
  const env = context.env
  const offered = context.req.header('sec-websocket-protocol')
  const hash = await sha256(tokenOf(offered) ?? '')
  const at = now()
  const term = context.req.param('term')
  const [service, row] = await Promise.all([serviceOf(env), env.DB.prepare(DOOR).bind(hash, at, term, '').first<Row>()])
  const socket = context.req.header('upgrade')?.toLowerCase() === 'websocket'
  if (!service.on) return socket ? refusedSocket('off', offered) : context.json({ error: NOT_FOUND }, 404)
  if (!socket) return context.json({ error: 'an online terminal is a websocket' }, 426)
  if (!row && !(await env.DB.prepare(WHO).bind(hash, at).first<{ who: string }>())) {
    return shutDoor(offered, SIGNED_OUT, SIGN_IN)
  }
  const named = deviceAtDoor(offered)
  if (!named) return shutDoor(offered, ASKED_WRONG, 'an online terminal socket names its device')
  const reached = row ? reachedOf(row) : null
  if (!reached) return refusedSocket('gone', offered)
  const [wake, name] = await Promise.all([
    reached.owns ? whyNotWake(env, reached.owner, at, service).then((why) => why ?? 'yes') : 'no',
    deviceName(env, named.device, reached.who),
  ])
  const answer = await askMachine(env, reached.machine, 'join', {
    upgrade: 'websocket',
    'x-orden-user': reached.owner,
    'x-orden-who': reached.who,
    'x-orden-device': named.device,
    'x-orden-device-name': name,
    'x-orden-term': reached.term,
    'x-orden-session': reached.session,
    'x-orden-guest': reached.guest ? 'yes' : 'no',
    'x-orden-role': reached.role ?? '',
    'x-orden-owns': reached.owns ? 'yes' : 'no',
    'x-orden-typing': reached.typing,
    'x-orden-wake': wake,
    'x-orden-login': hash,
  })
  const opened = openDoor(answer, named.protocol)
  if (opened) return opened
  note(`machine ${reached.machine}`, new Error('the machine did not take the socket'), null)
  return context.json({ error: AWAY }, 503, { 'retry-after': '1' })
})
