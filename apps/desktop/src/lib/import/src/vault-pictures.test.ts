import { describe, expect, test, vi } from 'vitest'
import { findLinks } from '@orden/markdown/links'
import { scanNote } from '@orden/scan/note'
import { restamped } from './apply'
import { readAs } from './read'
import { sourceOf } from './sources'

const ROOT = '/space'
const LINKS = [
  '![[pic.png]]',
  '![](pic.png)',
  '![[Pasted image 1.png]]',
  '![](Pasted%20image%201.png)',
  '![](<Pasted image 1.png>)',
  '![[photo.png]]',
  '![[dup.png]]',
  '![[Report.pdf]]',
]
const KEPT = [
  '![[gone.png]]',
  '![](gone%20too.png)',
  '![](../../../../../etc/x.png)',
  '![](/etc/x.png)',
  '![[../../../etc/x.png]]',
]
const SETTINGS: Record<string, string> = {
  root: '',
  folder: 'Assets/Inbox/',
  beside: 'Notes/Deep/',
  under: 'Notes/Deep/attachments/',
}
const bytes = (text: string) => new TextEncoder().encode(text)
const vault = (at: string) => [
  sourceOf('.obsidian/app.json', bytes('{}')),
  sourceOf('Notes/Deep/Day.md', bytes(`# Day\n\n${[...LINKS, ...KEPT].join('\n\n')}\n`)),
  ...['pic.png', 'Pasted image 1.png', 'Photo.PNG', 'dup.png', 'Report.pdf'].map((name) =>
    sourceOf(`${at}${name}`, bytes(name)),
  ),
  sourceOf('Zed/Far/Away/dup.png', bytes('far')),
]
const notes: Record<string, string> = { 'Home.md': '# Home\n' }
const files = ['pic.png', 'Pasted image 1.png']
for (const [folder, at] of Object.entries(SETTINGS)) {
  const plan = await readAs('obsidian', vault(at))
  for (const one of restamped(plan, new Set([...Object.keys(notes), ...files]), folder).files) {
    if (one.kind === 'note') notes[one.path] = one.text
    else files.push(one.path)
  }
}
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args?: { path?: string }) =>
    Promise.resolve(
      command === 'held_at'
        ? { root: ROOT, written: ROOT, path: args?.path }
        : command === 'scan_links'
          ? { notes: Object.entries(notes).map(([path, text]) => scanNote(path, text)), files }
          : undefined,
    ),
}))
const { links, picturePath } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
await links.build(ROOT)
describe('a vault imported beside pictures of the same name, for each place Obsidian keeps attachments', () => {
  for (const [folder, at] of Object.entries(SETTINGS)) {
    test(`${folder}: every picture the vault drew is drawn, and a link to nothing in the vault stays as written`, () => {
      const path = `${folder}/Notes/Deep/Day.md`
      const text = notes[path] ?? ''
      const drawn = findLinks(text)
        .filter((one) => one.embed)
        .map((one) => picturePath(one.target, `${ROOT}/${path}`, text, one.kind === 'wikilink'))
      const meant = ['pic.png', 'pic.png', ...Array<string>(3).fill('Pasted image 1.png'), 'Photo.PNG', 'dup.png']
      expect(drawn).toEqual([
        ...[...meant, 'Report.pdf'].map((name) => `${ROOT}/${folder}/${at}${name}`),
        ...KEPT.map(() => null),
      ])
      for (const link of KEPT) expect(text).toContain(link)
    })
  }
})
