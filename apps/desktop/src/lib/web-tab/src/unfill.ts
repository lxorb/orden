import { invoke } from '../../platform/src/api'

export const unfill = (tab: string): void => void invoke('web_unfill', { tab }).catch(() => undefined)
