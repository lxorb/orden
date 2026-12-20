import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { meantBy, shownSite, shownUrl } from './idn'
import { hostsReadFor, originKey, plainOrigin } from './web-address'

const MUNICH = 'https://xn--mnchen-3ya.de/'
beforeAll(async () => {
  await hostsReadFor(MUNICH)
})
describe('a name asked for before anything loaded the decoder', () => {
  const fresh = async () => {
    vi.resetModules()
    return import('./web-address')
  }
  afterEach(() => {
    vi.doUnmock('./idn')
  })
  test('shows as it is sent until the decoder is in, then as itself', async () => {
    const { shownHost } = await fresh()
    expect(shownHost('https://www.xn--mnchen-3ya.de/a')).toBe('xn--mnchen-3ya.de')
    await vi.waitFor(() => expect(shownHost('https://www.xn--mnchen-3ya.de/a')).toBe('münchen.de'))
  })
  test('is tracked while it shows as sent, and its listeners are told once the decoder is in', async () => {
    const scan = await fresh()
    let tracked = 0
    let told = 0
    scan.hostsTrackedBy(() => tracked++)
    scan.onHostsRead(() => told++)
    expect(scan.shownHost('https://xn--mnchen-3ya.de/')).toBe('xn--mnchen-3ya.de')
    expect([tracked, told]).toEqual([1, 0])
    await scan.hostsReadFor(MUNICH)
    expect([tracked, told]).toEqual([1, 1])
    expect(scan.shownHost('https://xn--mnchen-3ya.de/')).toBe('münchen.de')
    expect(tracked).toBe(1)
  })
  test('and one that could pass for another stays as it is sent', async () => {
    const { shownHost } = await fresh()
    expect(shownHost('https://xn--pple-43d.com/')).toBe('xn--pple-43d.com')
    await vi.waitFor(() => expect(shownHost('https://xn--mnchen-3ya.de/')).toBe('münchen.de'))
    expect(shownHost('https://xn--pple-43d.com/')).toBe('xn--pple-43d.com')
  })
  test('shows as it is sent, and throws nothing, while the decoder cannot load', async () => {
    let tries = 0
    vi.doMock('./idn', () => {
      tries++
      throw new Error('gone')
    })
    const { hostsReadFor: ready, shownHost } = await fresh()
    expect(shownHost(MUNICH)).toBe('xn--mnchen-3ya.de')
    await ready(MUNICH)
    expect(tries).toBe(2)
    expect(shownHost(MUNICH)).toBe('xn--mnchen-3ya.de')
    await ready(MUNICH)
    expect(tries).toBe(4)
  })
  test('is waited for when the name in punycode is written in capitals', async () => {
    const { hostsReadFor: ready, shownHost } = await fresh()
    await ready('https://XN--MNCHEN-3YA.de/a')
    expect(shownHost('https://XN--MNCHEN-3YA.de/a')).toBe('münchen.de')
  })
  test('is not loaded for words with no name in punycode', async () => {
    let tries = 0
    vi.doMock('./idn', () => {
      tries++
      return {}
    })
    const { hostsReadFor: ready, shownHost } = await fresh()
    await ready('https://münchen.de/ and https://example.com/')
    expect(shownHost('https://example.com/')).toBe('example.com')
    await vi.dynamicImportSettled()
    expect(tries).toBe(0)
  })
})

describe('a name that could pass for another', () => {
  const ascii = (name: string) => new URL(`https://${name}/`).hostname
  test.each([
    ['gıthub.com'],
    ['\u0237query.com'],
    ['\u0138ey.com'],
    ['faß.de'],
    ['ɡoogle.com'],
    ['ςιτι.com'],
    ['gòogle.com'],
    ['pаypal.com'],
    ['pàypal.com'],
    ['microsöft.com'],
    ['gi\u0307thub.com'],
    ['goo\u0323gle.com'],
    ['gøogle.com'],
  ])('%s stays punycode', (name) => {
    const host = ascii(name)
    expect(host).toContain('xn--')
    expect(plainOrigin(`https://${host}/`)).toBe(host)
  })
  test.each([['münchen.de'], ['zürich.ch'], ['españa.es'], ['việtnam.vn'], ['şişli.tr']])(
    '%s reads as itself',
    (name) => {
      expect(plainOrigin(`https://${ascii(name)}/`)).toBe(name)
    },
  )
})
describe('the key of a site', () => {
  test('is the spelling that does not change', () => {
    expect(originKey('https://www.xn--mnchen-3ya.de/a')).toBe('xn--mnchen-3ya.de')
    expect(originKey('http://xn--mnchen-3ya.de/')).toBe('http://xn--mnchen-3ya.de')
    expect(originKey('https://example.com:8443/')).toBe('example.com:8443')
    expect(originKey('view-source:https://xn--mnchen-3ya.de/')).toBe('view-source:xn--mnchen-3ya.de')
  })
  test('is read as the name it is only where it is shown', () => {
    expect(shownSite('xn--mnchen-3ya.de')).toBe('münchen.de')
    expect(shownSite('http://xn--mnchen-3ya.de')).toBe('http://münchen.de')
    expect(shownSite('')).toBe('')
  })
})
describe('Enter on a bar nobody typed in', () => {
  test('goes to the page itself', () => {
    const url = 'https://xn--mnchen-3ya.de/a'
    expect(meantBy('https://münchen.de/a', url)).toBe(url)
  })
  test('takes anything else as what was typed', () => {
    expect(meantBy('https://münchen.de/b', 'https://xn--mnchen-3ya.de/a')).toBe('https://münchen.de/b')
    expect(meantBy('words', null)).toBe('words')
  })
})
describe('a name that is not ASCII', () => {
  test.each([
    ['https://xn--mnchen-3ya.de/a', 'münchen.de'],
    ['https://www.xn--mnchen-3ya.de/', 'münchen.de'],
    ['https://xn--mnchen-3ya.de:8443/', 'münchen.de:8443'],
    ['http://xn--mnchen-3ya.de/', 'http://münchen.de'],
    ['https://xn--wgv71a119e.jp/', '日本語.jp'],
    ['https://xn--e1afmkfd.xn--p1ai/', 'пример.рф'],
    ['https://xn--fsqu00a.xn--0zwm56d/', '例子.测试'],
  ])('%s reads as %s', (url, shown) => {
    expect(plainOrigin(url)).toBe(shown)
  })
  test.each([
    ['https://xn--pple-43d.com/', 'xn--pple-43d.com'],
    ['https://xn--80ak6aa92e.com/', 'xn--80ak6aa92e.com'],
    ['https://xn--pple-zld.com/', 'xn--pple-zld.com'],
    ['https://xn--n3h.com/', 'xn--n3h.com'],
  ])('%s stays as it is', (url, shown) => {
    expect(plainOrigin(url)).toBe(shown)
  })
  test('judges each label by itself', () => {
    expect(plainOrigin('https://xn--pple-43d.xn--mnchen-3ya.de/')).toBe('xn--pple-43d.münchen.de')
  })
  test('Latin beside the writing systems that are written with it', () => {
    expect(plainOrigin('https://xn--abc-7k4bocn.jp/')).toBe('abcテスト.jp')
    expect(plainOrigin('https://xn--abc-u68do18h.cn/')).toBe('中文abc.cn')
  })
  test('Cyrillic that looks Latin reads as itself under a Cyrillic ending', () => {
    expect(plainOrigin('https://xn--80ak6aa92e.xn--p1ai/')).toBe('аррӏе.рф')
    expect(plainOrigin('https://xn--80ak6aa92e.ru/')).toBe('аррӏе.ru')
  })
  test('the whole address, for the field', () => {
    expect(shownUrl('https://xn--mnchen-3ya.de/a?b=c#d')).toBe('https://münchen.de/a?b=c#d')
    expect(shownUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(shownUrl('https://xn--pple-43d.com/')).toBe('https://xn--pple-43d.com/')
    expect(shownUrl('view-source:https://xn--mnchen-3ya.de/')).toBe('view-source:https://münchen.de/')
    expect(shownUrl('not an address')).toBe('not an address')
    expect(shownUrl('https://google.com@xn--mnchen-3ya.de/')).toBe('https://google.com@xn--mnchen-3ya.de/')
  })
})
