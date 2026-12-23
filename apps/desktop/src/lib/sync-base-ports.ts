import { providePort } from '@orden/contracts'
import { account, api, ApiError, BASE, fromServer, request } from './accounts/src/api'
import { BYTES_WITHIN, fetchInTime } from './platform/src/api'

providePort('sync.account', {
  get token() {
    return account.token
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
  listSpaces: (token) => api.listSpaces(token),
  changes: (token, spaceId, since) => api.changes(token, spaceId, since),
  noteVersions: (token, id) => api.noteVersions(token, id),
  noteVersion: (token, id, at) => api.noteVersion(token, id, at),
  devices: (token) => request('/v2/devices', { token }),
  statusOf: (error) => (error instanceof ApiError ? error.status : null),
  saidByServer: (error) => fromServer(error),
})
if (__ORDEN_APP__ === 'orden' || __ORDEN_APP__ === 'notes')
  providePort('sync.pairing', {
    pairSpaces: async (token, pairing) => (await import('./space-pairing/src/api')).pairSpaces(token, pairing),
  })
