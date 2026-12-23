import { needPort, type SyncNote, type SyncWorkspacePort } from '@orden/contracts'
import type { SharedDoc } from '@orden/editor'
import * as host from '../../platform/src/api'

export { invokeArriving as invoke, joinPath, keepJson, platform, stored, waited } from '../../platform/src/api'
export interface LiveNote extends SyncNote {
  readonly live: SharedDoc
}
export const account = () => needPort('sync.account')
export const remote = () => needPort('sync.api')
export const spacePairing = () => needPort('sync.pairing')
export const workspace = () => needPort('sync.workspace') as SyncWorkspacePort<LiveNote>
export const isNative = () => host.isNative
export const isDesktop = () => host.isDesktop
