import { expect, test } from 'vitest'
import { sought } from './sought'
import table from './sought-table.json'

test.each(table)('%j is sought as %j', (written, read) => expect(sought(written)).toBe(read))
