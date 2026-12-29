import { providers } from '@orden/markdown/providers'
import { describe, expect, test } from 'vitest'
import { FRAME_REFERRER, framePermissions, frameSandbox, framedPage } from './web-frame'

describe('what a card may actually have', () => {
  test('every provider gets the sandbox its row asked for', () => {
    for (const provider of providers()) {
      expect(frameSandbox(provider.sandbox), provider.id).toBe(provider.sandbox)
      expect(framePermissions(provider.allow), provider.id).toBe(provider.allow ?? '')
    }
  })
  test('and nothing a card asked for beyond the list', () => {
    expect(frameSandbox('allow-scripts allow-top-navigation allow-modals allow-downloads')).toBe('allow-scripts')
    expect(frameSandbox('allow-top-navigation-by-user-activation')).toBe('')
    expect(framePermissions('camera; microphone; geolocation; fullscreen')).toBe('fullscreen')
    expect(framePermissions('payment')).toBe('')
  })
  test.each([
    [undefined, ''],
    ['nonsense', ''],
  ])('%j', (input, wanted) => expect(frameSandbox(input)).toEqual(wanted))
})
describe('the referrer a frame sends', () => {
  test('is the origin, because no referrer at all is a video that will not play', () => {
    expect(FRAME_REFERRER).toBe('origin')
  })
})
describe('the page a card may frame', () => {
  test('one asked for over https, and only that', () => {
    expect(framedPage('https://www.youtube-nocookie.com/embed/a')).toBe('https://www.youtube-nocookie.com/embed/a')
    for (const address of [
      'http://x.test/a',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'blob:https://x.test/a',
      'about:blank',
      '/local/page',
      '',
    ]) {
      expect(framedPage(address), address).toBe(null)
    }
  })
  test('and never one on the page’s own origin, however it is spelled', () => {
    const own = 'https://orden.so'
    for (const address of ['https://orden.so/', 'https://ORDEN.so/v1/me', 'https://orden.so:443/anything?at=1']) {
      expect(framedPage(address, own), address).toBe(null)
    }
    expect(framedPage('https://www.youtube.com/embed/a', own)).toBe('https://www.youtube.com/embed/a')
    expect(framedPage('https://field.orden.so/', own)).toBe('https://field.orden.so/')
  })
})
