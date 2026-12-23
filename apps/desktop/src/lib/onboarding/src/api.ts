import { retried } from '../../ui-kit/src/api'
export { registerSetupParts } from './bring'
export { gate } from './gate.svelte'
export { default as SetupShell } from './SetupShell.svelte'
export const loadSetup = retried(() => import('./Setup.svelte'))
export const loadGuide = retried(() => import('./Guide.svelte'))
export const beginSetup = (signedIn: boolean): Promise<void> =>
  import('./setup-state.svelte').then((one) => one.setup.start(signedIn))
export const firstSpaceDoor = () => import('./first-space.svelte')
