import { test } from 'vitest'
import { walked } from './todo-walk'

test.each(Array.from({ length: 20 }, (_, at) => at + 1))('walk %i', { timeout: 20_000 }, (seed) => walked(seed, 40))
