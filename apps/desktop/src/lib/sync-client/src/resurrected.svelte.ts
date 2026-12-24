import { Standing } from '../../ui-kit/src/api'
import type { Resurrected } from './asking.svelte'

export const back = new Standing<Resurrected>({ on: 'undo-toast' })
