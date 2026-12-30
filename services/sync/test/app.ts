import { UNRELEASED_VERSION } from '@orden/sync-core'
import server from '../src'

export default {
  ...server,
  fetch: (...[request, env, context]: Parameters<typeof server.fetch>) => {
    if (!request.headers.has('x-orden-app')) request.headers.set('x-orden-app', UNRELEASED_VERSION)
    return server.fetch(request, env, context)
  },
}
