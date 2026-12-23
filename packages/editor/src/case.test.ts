// @vitest-environment jsdom
import { describe } from 'vitest'
import { turns } from '../test/notes'
import { lowerCase, titleCase, upperCase } from './case'

describe('changing case leaves what a link points to alone', () => {
  turns(upperCase, [
    ['say «hello» there', 'say «HELLO» there'],
    ['one t‸wo three', 'one T‸WO three'],
    ['«LOUD»', '«LOUD»'],
    ['«straße»', '«STRASSE»'],
    ['ßa‸b', 'SSA‸B'],
    ['h‸el‸lo world', 'H‸EL‸LO world'],
    ['«a cat ![cat](attachments/cat.png)»', 'A CAT ![CAT](attachments/cat.png)'],
    ['«remember this ^intro1»', 'REMEMBER THIS ^intro1'],
    ['«go [[Plan#^Step-1|next step]]»', 'GO [[Plan#^Step-1|NEXT STEP]]'],
    ['«back to [[#^intro1]]»', 'BACK TO [[#^intro1]]'],
  ])
  turns(lowerCase, [
    ['«SAY HELLO»', '«say hello»'],
    ['«KEEP THIS ^Plan-A»', 'keep this ^Plan-A'],
  ])
  turns(titleCase, [
    ["«the QUICK brown-fox don't»", "The Quick Brown-Fox Don't"],
    ['«élan über»', 'Élan Über'],
    ['«see [the docs](https://example.com/api/readme) now»', 'See [The Docs](https://example.com/api/readme) Now'],
    ['«the steps ![[Plan#^a1b2c3]]»', 'The Steps ![[Plan#^a1b2c3]]'],
  ])
})
