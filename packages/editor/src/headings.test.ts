import { expect, test } from 'vitest'
import { headingText } from './headings'

test.each([
  ['# Title', 'Title'],
  ['###### Deep', 'Deep'],
  ['   ## Title', 'Title'],
  ['## Title ##', 'Title'],
  ['## Title #', 'Title'],
  ['# C# and F#', 'C# and F#'],
  ['#', ''],
  ['## ##', ''],
])('the words the heading %j shows', (input, wanted) => expect(headingText(input)).toBe(wanted))
