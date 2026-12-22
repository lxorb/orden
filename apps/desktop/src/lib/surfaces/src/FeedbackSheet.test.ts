import { describe, expect, test } from 'vitest'
import { render } from 'svelte/server'

const { feedback } = await import('../../feedback/src/api')
const { account } = await import('../../accounts/src/api')
const FeedbackSheet = (await import('./FeedbackSheet.svelte')).default
describe('the sheet', () => {
  test('asks for the words and offers pictures until a report is received', () => {
    feedback.show()
    const html = render(FeedbackSheet).body
    expect(html).toContain('Describe the issue')
    expect(html).toContain('Add images')
    expect(html).not.toContain('type="file"')
    expect(html).not.toContain('Report received')
  })
  test('promises a personal answer, and tells what a report includes only behind the info mark', () => {
    feedback.show()
    const html = render(FeedbackSheet).body
    const told =
      'This report includes your description and images, your account if you are signed in, Orden’s version, your platform and the recent app log, with file paths removed.'
    expect(html).toContain('We will answer every single request personally')
    expect(html).toContain('Emil and David (Orden founders)')
    expect(html).toContain(`aria-label="${told}"`)
    expect(html.split(told)).toHaveLength(2)
  })
  test('says a fix is mailed only to somebody signed in', () => {
    const promise = 'We will email you when it is fixed.'
    feedback.show()
    expect(render(FeedbackSheet).body).not.toContain(promise)
    account.token = 'one'
    expect(render(FeedbackSheet).body).toContain(promise)
    account.token = null
  })
  test('confirms a received report and links its page', () => {
    feedback.show()
    feedback.received = { url: 'https://orden.so/v1/feedback/r1/key' }
    const html = render(FeedbackSheet).body
    expect(html).toContain('Report received')
    expect(html).toContain('href="https://orden.so/v1/feedback/r1/key"')
    expect(html).toContain('View your report')
    expect(html).not.toContain('Describe the issue')
  })
})
