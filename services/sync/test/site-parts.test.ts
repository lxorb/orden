import { expect, test } from 'vitest'
import { asCsv } from '../src/sync-server-engine/src/spaces/answers'
import { frontOf } from '../src/sync-server/src/site/front'

test('form answers become a spreadsheet where no answer is run as a formula', () => {
  const csv = asCsv([
    { at: 0, path: 'Hello.md', answers: { Name: '=HYPERLINK("http://evil.example","x")', page: 'forged' } },
    { at: 1000, path: 'Hello.md', answers: { Name: '@SUM(A1)', Age: '-5' } },
  ])
  expect(csv).toBe(
    [
      '"when","page","Name","page","Age"',
      `"1970-01-01T00:00:00.000Z","Hello.md","'=HYPERLINK(""http://evil.example"",""x"")","forged",""`,
      `"1970-01-01T00:00:01.000Z","Hello.md","'@SUM(A1)","","-5"`,
      '',
    ].join('\n'),
  )
})
test('a comment in the front matter goes no further than the note', () => {
  expect(frontOf('---\ntitle: Launch %% secret price 5 %%\n---\nWords %%to me\n').title).toBe('Launch')
  expect(frontOf('---\ntitle: Launch\n%%\ndescription: secret\n%%\n---\nWords\n').description).toBeUndefined()
  expect(frontOf('---\nnote: 50%% off\ntitle: Plan\ndescription: <!-- x\n---\nWords\n').title).toBe('Plan')
})
test('the front keeps what a published page and the tree show', () => {
  expect(
    frontOf(
      [
        '---',
        'title: The plan',
        'description: What we decided in March.',
        'cover: cover.png',
        'date: 2026-03-04',
        'icon: Rocket',
        'icon-color: red',
        '---',
        '# The plan',
        '',
        '```js',
        'const a = 1',
        '```',
        '',
        'We **decided** to [ship](x) [[a note|that note]].',
      ].join('\n'),
    ),
  ).toEqual({
    title: 'The plan',
    description: 'What we decided in March.',
    image: 'cover.png',
    date: '2026-03-04',
    summary: 'We decided to ship that note.',
    icon: 'Rocket',
    tint: 'red',
  })
  expect(frontOf('# Only a heading\n')).toEqual({ only: '# Only a heading' })
  expect(frontOf('')).toEqual({ only: '' })
})
