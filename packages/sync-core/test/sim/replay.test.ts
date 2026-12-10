import { test } from 'vitest'
import { replays } from './roads'
import { crowded, type Options, simulate } from './run'

test.each([
  ['words', { seed: 7441019194 }],
  ['words', { seed: 3 }],
  ['tree', crowded(1, 'tree')],
  ['order', crowded(2, 'order')],
  ['web', crowded(3, 'web')],
] as const)(
  'a %s walk run five times keeps every clientID and ends the same each time (lxorb/orden-issues#2092)',
  (_, options: Options) => replays(() => simulate(options)),
)
