import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { Licences } from '../licences'

function shipped(more: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'orden-licences-'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'borrowed', version: '1.2.3', license: 'MIT' }))
  for (const [name, text] of Object.entries(more)) writeFileSync(join(dir, name), text)
  return [join(dir, 'index.js')]
}
test('a library is named with the whole of its licence, and one that only points to a licence stops the build', () => {
  const all = new Licences()
  all.files(shipped({ LICENSE: 'Copyright (c) Somebody\n\nPermission is hereby granted', 'notice.ts': 'let code' }))
  expect(String(all)).toMatch(/borrowed 1\.2\.3\n\nCopyright \(c\) Somebody\n\nPermission is hereby granted$/)
  expect(String(all)).not.toContain('let code')
  all.files(shipped({ LICENSE: 'Licensed under the MIT license <LICENSE-MIT>' }))
  expect(() => String(all)).toThrow('borrowed (MIT) comes without its licence')
})
test('what the web engine is made of is named the same way', () => {
  const credits = join(mkdtempSync(join(tmpdir(), 'orden-credits-')), 'CREDITS.html')
  const entry = (name: string, licence: string) =>
    `<div class="product">\n<span class="title">${name}</span>\n<div class="license">\n<pre>${licence}</pre>\n</div>\n</div>\n`
  const all = new Licences()
  writeFileSync(
    credits,
    entry('zlib', 'Don&#x27;t &lt;sell&gt; it') + entry('a &amp; b', 'Don&#x27;t &lt;sell&gt;\nit'),
  )
  all.engine(credits)
  expect(String(all)).toMatch(/a & b\nzlib\n\nDon't <sell> it$/)
  writeFileSync(credits, entry('zlib', ''))
  all.engine(credits)
  expect(() => String(all)).toThrow('without a name or a licence')
})
