import { providePort } from '@orden/contracts'
import { account, api, ApiError, BASE, fromServer, request } from './accounts/src/api'
import { BYTES_WITHIN, fetchInTime } from './platform/src/api'

providePort('sync.account', {
  get signIn() {
    return account.signIn
  },
  get user() {
    return account.user
  },
  get spaces() {
    return account.spaces
  },
  get lockedSpaces() {
    return account.lockedSpaces
  },
  get signedIn() {
    return account.signedIn
  },
  loadSpaces: () => account.loadSpaces(),
  recheck: () => account.recheck(),
  signedOutBy: (error) => account.signedOutBy(error),
  forgetWithSession: (clear) => account.forgetWithSession(clear),
  askBeforeLeaving: (ask) => account.askBeforeLeaving(ask),
})
providePort('sync.api', {
  get base() {
    return BASE
  },
  get bytesWithin() {
    return BYTES_WITHIN
  },
  fetchInTime: (input, init, within) => fetchInTime(input, init, within),
  listSpaces: (by) => api.listSpaces(by),
  changes: (by, spaceId, since) => api.changes(by, spaceId, since),
  noteVersions: (by, id) => api.noteVersions(by, id),
  noteVersion: (by, id, at) => api.noteVersion(by, id, at),
  devices: (by) => request('/v2/devices', { token: by }),
  statusOf: (error) => (error instanceof ApiError ? error.status : null),
  saidByServer: (error) => fromServer(error),
})
if (__ORDEN_APP__ === 'orden' || __ORDEN_APP__ === 'notes')
  providePort('sync.pairing', {
    pairSpaces: async (by, pairing) => (await import('./space-pairing/src/api')).pairSpaces(by, pairing),
  })
