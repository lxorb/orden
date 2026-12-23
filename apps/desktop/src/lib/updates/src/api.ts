import { retried } from '../../ui-kit/src/api'
export const loadUpdateNotice = /* @__PURE__ */ retried(() => import('./UpdateNotice.svelte'))
export {
  asChannel,
  installStaged,
  ready,
  restartToUpdate,
  settled,
  settledForInstaller,
  switchWebChannel,
  webChannel,
} from './updater'
export { updates } from './updates.svelte'
export const loadWhatsNew = /* @__PURE__ */ retried(() => import('./WhatsNew.svelte'))
export { DOWNLOAD_URL, ISSUES_URL, SOURCE_URL } from './links'
