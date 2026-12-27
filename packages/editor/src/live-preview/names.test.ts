// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { noteView } from '../../test/notes'

test.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
  'a note opens and shows %s wherever it is the name of something',
  (name) => {
    const words = `[${name}] [a][${name}] ![${name}] [^${name}] :${name}: #${name} [[${name}]] \`${name}\` ^${name}`
    const note = `---\n${name}: 1\n---\n${words}\n\n> [!${name}]\n> b\n\n| ${name} |\n| - |\n| ${words} |`
    const defined = `\n\n[${name}]: https://a.test\n[^${name}]: c\n*[${name}]: d\n`
    for (const source of [note, `${note}\n\n[r]: https://r.test`, note + defined]) {
      const view = noteView(`${source}\n\nx‸`)
      expect(view.contentDOM.querySelector('td')?.textContent).toContain(name)
      expect(view.contentDOM.textContent).toContain(name)
      expect(view.contentDOM.textContent).not.toMatch(/undefined|native code|\[object/)
    }
  },
)
