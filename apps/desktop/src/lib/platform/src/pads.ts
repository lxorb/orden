import { Kept } from './kept.svelte'
import { readEach } from './records'
import { isString } from './stored'

export const padRoots = new Kept('orden:pads', (saved) => readEach(saved, (one) => (isString(one) ? one : null)))
