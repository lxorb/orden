import { beforeEach, describe, expect, test, vi } from 'vitest'
import { picturesOf } from '../src/sync-server/src/pictures'
import { asBeforeTheTree, call, mail, signIn, type TestEnv, testEnv } from './harness'

const HASH = 'ab'.repeat(32)
const URL = `https://orden.so/i/${HASH}.png`
describe('the pictures a body shows', () => {
  test('are its picture embeds and its image tags', () => {
    expect([...picturesOf(`Before\n\n![a cat](${URL})\n`)]).toEqual([HASH])
    expect([...picturesOf(`![](<${URL}> "title")`)]).toEqual([HASH])
    expect([...picturesOf(`<img alt="x" src="${URL}">`)]).toEqual([HASH])
  })
  test.each([
    ['a picture in a list item', `- item\n\n    ![](${URL})\n`],
    ['a picture in a nested list', `- a\n    - b ![](${URL})\n`],
    ['a picture in a quote', `> ![](${URL})`],
    ['a picture in a callout', `> [!note]\n> ![](${URL})`],
    ['a picture in a table', `| a |\n|---|\n| ![](${URL}) |`],
    ['a picture inside a link', `[![](${URL})](https://example.com)`],
    ['an image tag over several lines', `<div>\n<img\n  src="${URL}">\n</div>`],
    ['a picture whose words hold brackets', `![a [b] c](${URL})`],
    ['a picture after a code span', `\`x\` ![](${URL})`],
    ['a picture under a numbered list', `1. a\n\n\t![](${URL})`],
    ['a wiki embed of the address', `![[${URL}]]`],
    ['a cover', `---\ncover: ${URL}\n---\nbody`],
    ['a page image', `---\nimage: ${URL}\n---\nbody`],
    ['an address without the host', `![](/i/${HASH}.png)`],
    ['an extension in capitals', `![](${URL.replace('.png', '.PNG')})`],
    ['a picture with a size', `![|300](${URL})`],
    ['a picture by reference', `![a][r]\n\n[r]: ${URL}\n`],
    ['an image tag with a source set', `<img srcset="${URL} 2x">`],
    ['an image tag whose words hold a bracket', `<img alt="a>b" src="${URL}">`],
    ['an image tag with an entity in its address', `<img src="https://orden.so&#47;i/${HASH}.png">`],
    ['a picture element', `<picture><source srcset="${URL}"><img src="x.png"></picture>`],
    ['a film with a poster', `<video poster="${URL}"></video>`],
    ['a background in a style', `<div style="background-image:url(${URL})">x</div>`],
    ['a picture by a shortcut reference', `![l]\n\n[l]: ${URL}\n`],
    ['a group behind a picture on a canvas', JSON.stringify({ nodes: [{ type: 'group', background: URL }] })],
    ['a picture by a collapsed reference', `![Shot][]\n\n[shot]: <${URL}>\n`],
    ['a picture after a fence that held another mark', `~~~\n\`\`\`\n~~~\n![](${URL})`],
    [
      'a picture card on a canvas',
      JSON.stringify({ nodes: [{ id: 'a', type: 'file', file: URL, x: 0, y: 0 }], edges: [] }),
    ],
    [
      'a picture in a canvas text card',
      JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: `![](${URL})` }], edges: [] }),
    ],
  ])('count %s', (_, body) => {
    expect([...picturesOf(body)]).toEqual([HASH])
  })
  test.each([
    ['prose', `see /i/${HASH} here`],
    ['a link that is not a picture', `[the file](${URL})`],
    ['inline maths, which is drawn as code', `$![x](${URL})$`],
    ['an indented code block', `para\n\n    ![x](${URL})\n`],
    ['an escaped picture, which is a link', `\\![x](${URL})`],
    ['an HTML comment', `<!-- ![x](${URL}) -->`],
    ['the words of an image tag', `<img alt="${URL}" src="https://example.com/y.png">`],
    ['a tag that is not the source', `<img data-src="${URL}">`],
    ['the words between tags', `<p>see ${URL}</p>`],
    ['a tag the renderer escapes as words', `<img/src="${URL}">`],
    ['a link tag', `<a href="${URL}">the file</a>`],
    ['an autolink', `<${URL}>`],
    ['a link card on a canvas', JSON.stringify({ nodes: [{ type: 'link', url: URL }] })],
    ['a reference defined only in code', `![a][l]\n\n\`\`\`\n[l]: ${URL}\n\`\`\`\n`],
    ['a cover that is not at the top', `hi\n\n---\ncover: ${URL}\n---\n`],
    ['another key of the front matter', `---\nlink: ${URL}\n---\nhi`],
    ['a reference only a link uses', `[a][r]\n\n[r]: ${URL}\n`],
    ['a code span', `see \`![](${URL})\``],
    ['a fence', `\`\`\`\n![](${URL})\n\`\`\`\n`],
    ['a comment', `%% ![](${URL}) %%`],
    ['another address', `![](https://orden.so/x/${HASH}.png)`],
    ['a canvas text card', JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: URL }] })],
  ])('and not a hash named in %s', (_, body) => {
    expect([...picturesOf(body)]).toEqual([])
  })
})
describe('the pictures of a note whose HTML is live', () => {
  const split = `https://orden.so/i/${HASH.slice(0, 32)}`
  test.each([
    ['an image in an svg', `<svg><image href="${URL}" width="10" height="10"/></svg>`],
    ['a style element', `<style>.x{background:url(${URL})}</style><div class="x">a</div>`],
    ['a table background', `<table background="${URL}"><tr><td>a</td></tr></table>`],
    ['an image set in a style', `<div style='background-image:image-set("${URL}" 1x)'>a</div>`],
    ['a line break inside an address', `<img src="${split}\n${HASH.slice(32)}.png">`],
    ['a tab written as a reference', `<img src="${split}&Tab;${HASH.slice(32)}.png">`],
  ])('count %s, and only there', (_, body) => {
    expect([...picturesOf(body, true)]).toEqual([HASH])
    expect([...picturesOf(body)]).toEqual([])
  })
  test('and still not a hash in its prose or its code', () => {
    expect([...picturesOf(`see ${URL} and \`${URL}\``, true)]).toEqual([])
  })
})
describe('what a saved note writes down', () => {
  let env: TestEnv
  let token: string
  let space: string
  const body = `<svg><image href="${URL}"/></svg>`
  const kept = () => env.db.prepare('select hash from note_pictures').all()
  beforeEach(async () => {
    env = testEnv()
    token = await signIn(env, 'a@b.dev')
    space = (await call(env, '/v1/spaces', { token, body: { name: 'Mine' } })).json.space.id
  })
  test('reads live HTML in a space nobody else is in', async () => {
    await call(env, `/v1/spaces/${space}/notes`, { token, body: { path: 'A.md', content: body } })
    expect(kept()).toEqual([{ hash: HASH }])
  })
  test('and HTML as words in a space somebody else is in', async () => {
    await mail(() =>
      call(env, `/v1/spaces/${space}/share/invite`, {
        token,
        body: { email: 'other@b.dev', role: 'write' },
      }),
    )
    await call(env, `/v1/spaces/${space}/notes`, { token, body: { path: 'A.md', content: body } })
    expect(kept()).toEqual([])
  })
  test('are of the words that stand, where one save overtakes another', async () => {
    asBeforeTheTree(env)
    const made = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path: 'A.md', content: 'words' } })
    const save = (content: string) =>
      call(env, `/v1/notes/${made.json.note.id}`, { method: 'PUT', token, body: { content } })
    env.beforeBatch(/insert or ignore into note_pictures/, async () => {
      await save('no picture')
    })
    await save(body)
    const read = await call(env, `/v1/notes/${made.json.note.id}`, { token })
    expect(read.json.content).toBe('no picture')
    expect(kept()).toEqual([])
    expect(env.db.prepare('select front_rev > 0 as read from notes where path = ?').get('A.md')).toEqual({ read: 1 })
  })
  test('and of the icon that stands, where one is chosen as the words are saved', async () => {
    const icon = 'cd'.repeat(32)
    const made = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path: 'A.md', content: 'words' } })
    const save = () => call(env, `/v1/notes/${made.json.note.id}`, { method: 'PUT', token, body: { content: body } })
    env.beforeBatch(/insert or ignore into note_pictures/, () => {
      const meta = JSON.stringify({ icon: `https://orden.so/i/${icon}.png` })
      env.db.prepare('update notes set meta = ? where path = ?').run(meta, 'A.md')
      return Promise.resolve()
    })
    await vi.waitFor(async () => expect((await save()).status).toBe(200))
    expect(kept()).toEqual([{ hash: HASH }, { hash: icon }])
    expect(env.db.prepare('select front_rev > 0 as read from notes where path = ?').get('A.md')).toEqual({ read: 1 })
  })
})
