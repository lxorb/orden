import { HERE, type Into, pathOf } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../link-index/src/api', async () => {
  const { assetUrl, imageUrl } = await import('../../platform/src/api')
  return {
    links: {
      reachedOf: (_from: Into, link: { target: string }) => (link.target.toLowerCase() === 'plan' ? 'Plan.md' : null),
    },
    notePicture: (src: string, from: Into, source: string) =>
      src === 'kept.png' ? assetUrl('/space/pictures/kept.png') : imageUrl(src, pathOf(from), source),
  }
})
const { cardHtml, fileShown, fileSource, fileUrl, keptByAccount, pageOfFile } = await import('./render')
const HOSTILE = '<img src=x onerror="alert(1)"> and <u>more</u>'
describe('a card on the plane', () => {
  test('is a small page, rendered the way the reading view renders one', () => {
    const html = cardHtml('# Heading\n\n- one\n- two\n', '/space/Board.canvas', true)
    expect(html).toContain('<h1')
    expect(html).toContain('<li>')
  })
  test('draws the box of a task, ticked where it is done', () => {
    const html = cardHtml('- [ ] open\n- [x] done\n\n  more\n', '/space/Board.canvas', true)
    expect([...html.matchAll(/<svg class="tick"[^>]*aria-checked="(\w+)"/g)].map((one) => one[1])).toEqual([
      'false',
      'true',
    ])
    expect(html).not.toContain('<input')
  })
  test('resolves a link against the plane it sits on', () => {
    const html = cardHtml('See [[Plan]].\n', '/space/Board.canvas', true)
    expect(html).toContain('href="Plan.md"')
  })
  test('has no link to a place within itself, for a card does not scroll', () => {
    const text =
      '# Up\n\n[up](#up) <a href="">no</a> <a href=" #up">up</a> [[#Up]] [^1] [out](Plan.md#up)\n\n[^1]: The note.\n'
    const html = cardHtml(text, '/space/Board.canvas', true)
    expect([...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((one) => one[1])).toEqual(['Plan.md#up'])
    expect(html.match(/<a\b/g)).toHaveLength(7)
  })
  test('draws the HTML in it, for a plane the reader drew', () => {
    expect(cardHtml(HOSTILE, HERE, true)).toContain('<img src="x"> and <u>more</u>')
  })
  test('shows the HTML as characters, for a plane from anywhere else', () => {
    const html = cardHtml(HOSTILE, HERE, false)
    expect(html).not.toContain('<img src=')
    expect(html).not.toContain('<u>more</u>')
    expect(html).toContain('&lt;img src=x')
  })
  test('remembers the two answers apart', () => {
    expect(cardHtml(HOSTILE, HERE, true)).toContain('<img src=')
    expect(cardHtml(HOSTILE, HERE, false)).not.toContain('<img src=')
    expect(cardHtml(HOSTILE, HERE, true)).toContain('<img src=')
  })
})
describe('a picture in a card', () => {
  const sources = (html: string) => [...html.matchAll(/<img [^>]*src="([^"]*)"/g)].map((one) => one[1])
  test('is found beside the plane, as a note finds its pictures', () => {
    const [src] = sources(cardHtml('![a](pictures/a.png)\n', '/space/Board.canvas', true))
    expect(src).not.toBe('pictures/a.png')
    expect(src).toContain('/space/pictures/a.png')
  })
  test('named alone is found wherever the space keeps it', () => {
    const [src] = sources(cardHtml('![[kept.png]]\n', '/space/Board.canvas', false))
    expect(src).toContain('/space/pictures/kept.png')
  })
  test('on the network is left where it is', () => {
    const html = cardHtml('![a](https://x.test/a.png)\n', '/space/Board.canvas', true)
    expect(sources(html)).toEqual(['https://x.test/a.png'])
  })
})
describe('a picture on the plane', () => {
  test('kept by the account is loaded from its address as it is', () => {
    const kept = 'https://sync.orden.so/i/ab12cd.png'
    expect(fileUrl(kept, '/space/Board.canvas', '/space')).toBe(kept)
    expect(fileUrl('HTTP://example.com/a.png', '/space/Board.canvas', '/space')).toBe('HTTP://example.com/a.png')
  })
  test('kept in the space is loaded from the space', () => {
    expect(fileUrl('pictures/a.png', '/space/Board.canvas', '/space')).toContain('pictures/a.png')
    expect(fileUrl('pictures/a.png', '/space/Board.canvas', '/space')).not.toBe('pictures/a.png')
    expect(fileUrl('pictures/a.png', HERE, null)).toBe('pictures/a.png')
  })
})
describe('a card the web app wrote before #364', () => {
  const HASH = 'f41264ebbcf7b79f05aa6c7992fd339248711a8f0c775c7394a8c71bb3e1eea3'
  test('names the account’s picture as a path, and is loaded from the account', () => {
    expect(keptByAccount(`i/${HASH}.png`, true)).toBe(`https://orden.so/i/${HASH}.png`)
  })
  test('is left alone signed out, and every other card is', () => {
    expect(keptByAccount(`i/${HASH}.png`, false)).toBeNull()
    expect(keptByAccount('i/cat.png', true)).toBeNull()
    expect(keptByAccount(`pictures/i/${HASH}.png`, true)).toBeNull()
    expect(keptByAccount(`assets/${HASH.slice(0, 16)}.png`, true)).toBeNull()
  })
})
describe('a file card', () => {
  test('is shown by what the file holds', () => {
    expect(fileShown('pictures/Sun.PNG')).toBe('picture')
    expect(fileShown('clips/Talk.mp4')).toBe('film')
    expect(fileShown('https://example.com/clip.webm?t=3')).toBe('film')
    expect(fileShown('sounds/Song.mp3')).toBe('sound')
    expect(fileShown('papers/Thesis.pdf')).toBe('pdf')
    expect(fileShown('Plan.md')).toBe('words')
    expect(fileShown('Board.canvas')).toBe('file')
    expect(fileShown('Books.base')).toBe('file')
  })
  test('of a film, a sound or a PDF is never read as words', async () => {
    for (const file of ['clips/Talk.mp4', 'sounds/Song.mp3', 'papers/Thesis.pdf', 'Sun.png']) {
      expect(await fileSource(file, '/space/Board.canvas')).toBeNull()
    }
  })
})
describe('the page a PDF card shows', () => {
  test('is the one its subpath names, else the first', () => {
    expect(pageOfFile({ subpath: '#page=4' })).toBe(4)
    expect(pageOfFile({ subpath: '#Heading' })).toBe(1)
    expect(pageOfFile({ subpath: '#page=0' })).toBe(1)
    expect(pageOfFile({})).toBe(1)
  })
})
