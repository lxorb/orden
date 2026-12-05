import { FiltersEngine } from '@ghostery/adblocker'
import type { OnBeforeRequestListenerDetails } from 'electron'
import { describe, expect, it } from 'vitest'
import { blocks, LISTS, OPTIONS } from '../src/blocking'

const filters = FiltersEngine.parse('||ads.example^\n@@||ads.example/allowed.js', OPTIONS)
const from = (
  url: string,
  resourceType: OnBeforeRequestListenerDetails['resourceType'] = 'script',
  top = 'http://127.0.0.1:4000/',
) => ({
  url,
  resourceType,
  referrer: '',
  frame: { url: top, top: { url: top } },
})
describe('content blocking', () => {
  it('cancels a listed request and lets the rest through', () => {
    expect(blocks(filters, from('https://ads.example/tag.js'))).toBe(true)
    expect(blocks(filters, from('https://ads.example/pixel.gif', 'image'))).toBe(true)
    expect(blocks(filters, from('http://127.0.0.1:4000/app.js'))).toBe(false)
    expect(blocks(filters, from('https://ads.example/allowed.js'))).toBe(false)
  })
  it('never cancels the page itself or what is not on the web', () => {
    expect(blocks(filters, from('https://ads.example/', 'mainFrame'))).toBe(false)
    expect(blocks(filters, from('blob:https://ads.example/1'))).toBe(false)
  })
  it('reads the lists that uBlock Origin Lite starts with', () => {
    const hosts = LISTS.map((one) => new URL(one).hostname)
    expect(hosts).toEqual(expect.arrayContaining(['ublockorigin.github.io', 'easylist.to', 'pgl.yoyo.org']))
    expect(LISTS.some((one) => one.endsWith('/easyprivacy.txt'))).toBe(true)
  })
})
