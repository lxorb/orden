import { retried } from '../../ui-kit/src/api'
export { registerSetupParts } from './bring'
export { firstStart } from './first-start'
export { gate } from './gate.svelte'
export { default as SetupShell } from './SetupShell.svelte'
export const loadSetup = retried(() => import('./Setup.svelte'))
export const loadGuide = retried(() => import('./Guide.svelte'))
