import { describe, expect, it } from 'vitest'
import { asksOf, dialogOf } from '../src/page-asks'

describe("what a web page asks of the user, in Orden's words", () => {
  it('names the camera and the microphone apart', () => {
    expect(asksOf('media', ['audio'])).toEqual(['microphone'])
    expect(asksOf('media', ['audio', 'video'])).toEqual(['microphone', 'camera'])
    expect(asksOf('media', [])).toBe('deny')
    expect(asksOf('media', ['audio', 'speaker'])).toBe('deny')
  })
  it('asks for what Orden can ask about, gives the harmless and refuses the rest', () => {
    expect(asksOf('geolocation')).toEqual(['location'])
    expect(asksOf('notifications')).toEqual(['notifications'])
    expect(asksOf('clipboard-read')).toEqual(['clipboard'])
    expect(asksOf('fullscreen')).toBe('allow')
    expect(asksOf('clipboard-sanitized-write')).toBe('allow')
    expect(asksOf('openExternal')).toBe('deny')
    expect(asksOf('unknown')).toBe('deny')
  })
  it("reads a page's dialog with the site it came from", () => {
    expect(dialogOf({ url: 'https://a.test/x?y', message: 'Sure?', type: 'confirm' })).toEqual({
      kind: 'confirm',
      message: 'Sure?',
      default: null,
      origin: 'https://a.test',
    })
    expect(dialogOf({ url: 'about:blank', message: '', type: 'alert' })?.origin).toBe(null)
    expect(dialogOf({ url: 'https://a.test/', message: '', type: 'print' })).toBe(null)
  })
})
