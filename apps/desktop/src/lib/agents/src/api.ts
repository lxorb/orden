import './shell-parts'
export { asking } from './ui/asking.svelte'
export const agentsUi = () => import('./ui/live.svelte')
export const agentStandIn = () => import('./fake')
export const loadAgentRows = () => import('./ui/AgentRows.svelte')
export const loadAgentSession = () => import('./ui/AgentSession.svelte')
export const loadTakeoverBar = () => import('./ui/TakeoverBar.svelte')
