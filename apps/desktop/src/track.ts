import './lib/backend-ports'
import './lib/sync-base-ports'
import './lib/no-workspace-ports'
import '@orden/themes'
import { account } from './lib/accounts/src/api'
import { startPhoneApp } from './lib/phone-app/src/api'
import { loadTrackApp, TrackNav } from './lib/track-app/src/api'

const nav = new TrackNav()
if (__DRIVEABLE__) {
  Object.assign(window, {
    ordenApp: { account, nav, time: () => import('./lib/time/src/time.svelte').then((one) => one.time) },
  })
}
await startPhoneApp(async () => {
  const [{ default: TrackApp }, screens] = await Promise.all([
    loadTrackApp(),
    import('./lib/time/src/track/screens'),
    import('./lib/time/src/start.svelte'),
  ])
  return [TrackApp, { screens, nav }]
})
