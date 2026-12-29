import machine from '../../machine/dist/machine.bin'
import worker from './index'
import { carry } from './sync-server-machines/src/api'
carry(machine)
export { AccountHub, AppRelay, ChatLog, NoteRoom } from './index'
export { Machine } from './sync-server-machines/src/api'
export default worker
