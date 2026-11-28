import { describe, expect, test } from 'vitest'
import { answersFrom, asCsv, formOf, formHtml } from '../src/sync-server/src/site/form'
import { plainWords } from '../src/sync-server/src/site/words'

describe('the words a note is indexed by', () => {
  test('are its prose, not its markup', () => {
    const said = plainWords(
      [
        '---',
        'title: The plan',
        '---',
        '# The plan',
        '',
        'We **shipped** it, see [the note](notes/one) and [[another]].',
        '',
        '```js',
        'const secret = 1',
        '```',
        '',
        '![a shot](/i/abc.png)',
      ].join('\n'),
    )
    expect(said).toContain('We shipped it')
    expect(said).toContain('the note')
    expect(said).toContain('another')
    expect(said).not.toContain('const secret')
    expect(said).not.toContain('/i/abc.png')
    expect(said).not.toContain('title: The plan')
  })
})
describe('a form in a note', () => {
  const fence = [
    'title: Say hello',
    'send: Send it',
    'fields:',
    '  - Your name',
    '  - Your email: email',
    '  - * What you want to say: lines',
    '  - Which day: choice Monday | Tuesday',
  ].join('\n')
  test('is read as the questions it asks', () => {
    const form = formOf(fence)
    expect(form?.title).toBe('Say hello')
    expect(form?.send).toBe('Send it')
    expect(form?.fields.map((one) => [one.label, one.kind, one.required])).toEqual([
      ['Your name', 'text', false],
      ['Your email', 'email', false],
      ['What you want to say', 'lines', true],
      ['Which day', 'choice', false],
    ])
    expect(form?.fields[3]?.choices).toEqual(['Monday', 'Tuesday'])
  })
  test('a fence that is not a form stays a fence', () => {
    expect(formOf('const a = 1')).toBeNull()
    expect(formOf('fields:')).toBeNull()
  })
  test('is drawn as a form that posts to the note that asked', () => {
    const html = formHtml(formOf(fence)!, 'note-1', false, null)
    expect(html).toContain('method="post" action="/form/note-1"')
    expect(html).toContain('<textarea name="what-you-want-to-say" rows="4" required>')
    expect(html).toContain('<option>Monday</option>')
    expect(html).toContain('Send it')
  })
  test('and says thank you where the answer landed', () => {
    expect(formHtml(formOf(fence)!, 'note-1', true, null)).toContain('Thank you')
  })
  test('reads an answer against the questions, not as it arrives', () => {
    const form = formOf(fence)!
    const sent = new FormData()
    sent.set('your-name', 'Ada')
    sent.set('what-you-want-to-say', 'Hello')
    sent.set('nothing-asked', 'dropped')
    const read = answersFrom(form, sent)
    expect(read).toEqual({ answers: { 'Your name': 'Ada', 'What you want to say': 'Hello' } })
  })
  test('refuses a question it needs answered', () => {
    const sent = new FormData()
    sent.set('your-name', 'Ada')
    expect(answersFrom(formOf(fence)!, sent)).toEqual({ wrong: '2-needed' })
    expect(formHtml(formOf(fence)!, 'note-1', false, '2-needed')).toContain(
      '<p class="wrong">What you want to say is needed.</p>',
    )
  })
  test('says only what the form can say went wrong, not what a link wrote', () => {
    for (const wrong of ['Pay at evil.example', '9-needed', 'constructor']) {
      expect(formHtml(formOf(fence)!, 'note-1', false, wrong)).not.toContain('class="wrong"')
    }
  })
  test('and an address that is not one', () => {
    const sent = new FormData()
    sent.set('your-email', 'ada')
    sent.set('what-you-want-to-say', 'Hello')
    expect(answersFrom(formOf(fence)!, sent)).toEqual({ wrong: '1-address' })
  })
  test('the answers become a spreadsheet, one column per question', () => {
    const csv = asCsv([
      { at: 0, path: 'Hello.md', answers: { 'Your name': 'Ada', 'What you want to say': 'Hello' } },
      { at: 1000, path: 'Hello.md', answers: { 'Your name': 'Grace' } },
    ])
    expect(csv.split('\n')[0]).toBe('"when","page","Your name","What you want to say"')
    expect(csv).toContain('"Hello.md","Ada","Hello"')
    expect(csv).toContain('"Grace",""')
  })
  test('where an answer is never run as a formula, and a number stays one', () => {
    const csv = asCsv([
      { at: 0, path: 'Hello.md', answers: { Name: '=HYPERLINK("http://evil.example","x")' } },
      { at: 0, path: 'Hello.md', answers: { Name: '@SUM(A1)', Age: '-5' } },
    ])
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"",""x"")"`)
    expect(csv).toContain(`"'@SUM(A1)","-5"`)
  })
  test('and a question called page leaves the page column alone', () => {
    const csv = asCsv([{ at: 0, path: 'Hello.md', answers: { page: 'forged' } }])
    expect(csv).toBe('"when","page","page"\n"1970-01-01T00:00:00.000Z","Hello.md","forged"\n')
  })
})
