import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'
import { unasked } from '../../../scripts/ratchets/unasked-writes'

test('no module writes into a space without asked() or a catch more often than its baseline', async () => {
  expect(explain('unasked-writes', await held('unasked-writes'))).toBe('')
})

test('a gated write that lets a refusal through is counted, however it is written', () => {
  expect(unasked(`await invoke('write_note', { path, content })`)).toBe(1)
  expect(unasked(`await invoke<string>('fresh_folder', { path: joinPath(a, b) })`)).toBe(1)
  expect(unasked(`turn.write(() => invoke(isFolder ? 'delete_folder' : 'delete_note', { path }))`)).toBe(1)
  expect(unasked(`const path = await writeNewNote(joinPath(dir, name), text)`)).toBe(1)
  expect(unasked(`await this.desk.writeInTurn(path, kept)`)).toBe(1)
  expect(unasked(`await writeFile?.(path, kept)`)).toBe(1)
  expect(unasked(`await invoke('create_folder', { path }).catch(() => undefined)`)).toBe(1)
  expect(unasked(`await asked(() => go(')'))\nawait writeFile(a, b)`)).toBe(1)
  expect(unasked(`// asked(() => (\nawait writeFile(a, b)`)).toBe(1)
  expect(unasked(`const t = \`\${asked(() => 1)}(\`\nawait writeFile(a, b)`)).toBe(1)
  expect(unasked(`const r = /asked\\(/\nawait writeFile(a, b)`)).toBe(1)
  expect(unasked(`<a href="x">y</a> <button onclick={() => writeFile(p, t)}>Save</button>`, true)).toBe(1)
  expect(unasked(`<p>Don't</p> <button onclick={() => writeFile(p, t)}>Save</button>`, true)).toBe(1)
  expect(
    unasked(`<p>{x.replace(/'/g, '')}</p>\n<p>It's</p> <button onclick={() => writeFile(p, t)}>Save</button>`, true),
  ).toBe(1)
  expect(unasked(`<button onclick={() => asked(() => writeFile(p, t))}>Save</button>`, true)).toBe(0)
  expect(unasked(`<script lang="ts">\n  await writeFile(a, b)\n</script>\n<p>writeFile(c, d)</p>`, true)).toBe(1)
  expect(unasked(`await asked(() => writeFile(a, b))\nawait writeFile(c, d)`)).toBe(1)
})

test('a gated write is counted through a cast, a template without parts, or a function nested inside asked()', () => {
  expect(unasked(`void (invoke as Call)('write_note', { path })`)).toBe(1)
  expect(unasked(`await invoke!('write_note', { path })`)).toBe(1)
  expect(unasked('<button onclick={() => invoke(`write_note`, { path })}>Save</button>', true)).toBe(1)
  expect(unasked('await invoke(`write_note`, { path })')).toBe(1)
  expect(unasked(`await asked(async () => {\n  later(() => writeFile(a, b))\n})`)).toBe(1)
  expect(unasked(`await asked(async () => {\n  await writeFile(a, b)\n})`)).toBe(0)
  expect(unasked(`void asked(() => ready.then(() => writeFile(a, b)))`)).toBe(0)
  expect(unasked(`void asked(() => Promise.all(xs.map((x) => writeFile(x, b))))`)).toBe(0)
  expect(unasked(`void asked(() => ready.then(() => later(() => writeFile(a, b))))`)).toBe(1)
  expect(unasked(`void ready.then(() => writeFile(a, b))`)).toBe(1)
  expect(unasked(`void asked(async () => {\n  await Promise.all(xs.map((x) => writeFile(x, b)))\n})`)).toBe(0)
  expect(unasked(`void asked(async () => {\n  return ready.then(() => writeFile(a, b))\n})`)).toBe(0)
  expect(unasked(`void asked(async () => {\n  xs.map((x) => writeFile(x, b))\n})`)).toBe(1)
  expect(unasked(`void asked(async () => {\n  void ready.then(() => writeFile(a, b))\n})`)).toBe(1)
})

test('a gated write inside asked(), caught quietly by name, only declared, or only written in a comment or string is not counted', () => {
  expect(unasked(`await asked(() => writeNewNote(joinPath(dir, name), text))`)).toBe(0)
  expect(unasked(`await asked(async () => {\n  await invoke('rename_note', { from, to })\n})`)).toBe(0)
  expect(unasked(`await invoke('create_folder', { path: folderOf(to) }).catch(quietly)`)).toBe(0)
  expect(unasked(`await writeFile(path, words)\n    .catch(quietly)`)).toBe(0)
  expect(unasked(`// await writeFile(path, words)\nconst said = 'writeFile(a, b)'`)).toBe(0)
  expect(unasked(`await keepVersion(path, before)`)).toBe(0)
  expect(unasked(`export async function writeFile(path: string, body: string): Promise<void> {}`)).toBe(0)
  expect(unasked(`keepVersion(path: string, text: string): Promise<unknown>`)).toBe(0)
  expect(unasked(`await invoke('read_note', { path })\nawait rewriteFile(a)`)).toBe(0)
})
