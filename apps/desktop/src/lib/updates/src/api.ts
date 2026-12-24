import { retried } from '../../ui-kit/src/api'
export const loadUpdateNotice = /* @__PURE__ */ retried(() => import('./UpdateNotice.svelte'))
export {
  asChannel,
  install,
  ISSUES_URL,
  restart,
  settled,
  settledForInstaller,
  SOURCE_URL,
  switchWebChannel,
  webChannel,
} from './updater'
export { updates } from './updates.svelte'
export const loadWhatsNew = /* @__PURE__ */ retried(() => import('./WhatsNew.svelte'))
