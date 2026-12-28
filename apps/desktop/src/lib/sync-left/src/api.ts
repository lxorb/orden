import { account } from '../../accounts/src/api'
export type { LeftNote, LeftSpace } from './left-record'
export const leftRecord = () => import('./left-record')
export const asides = () => import('./asides')
export const ancestry = () => import('./ancestry')
export const returning = () => import('./returning')
export const settling = () => import('./settling')
export const wholeLists = () => import('./whole')
if ('settling' in account) account.settling.doneBy(async () => (await settling()).settleLocalNotes())
export const parts = () =>
  Promise.all([
    import('./ancestry'),
    import('./asides'),
    import('./left-record'),
    import('./returning'),
    import('./settling'),
    import('./whole'),
  ])
