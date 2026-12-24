import { LanguageDescription } from '@codemirror/language'
import { languages as stock } from '@codemirror/language-data'
import { htmlToMarkdown } from '@orden/markdown/from-html'
import { describe, expect, test } from 'vitest'
import { DIAGRAM_LANGUAGES } from '@orden/markdown/diagrams'
import { SPELLINGS } from './language-spellings'
import { fenceLanguages } from './languages'
import { isRunnableLanguage } from './run/door'

const languages = await fenceLanguages()
const languageFor = (word: string) => LanguageDescription.matchLanguageName(languages, word, true)?.name ?? null
const RUN = ['js', 'javascript', 'mjs', 'cjs']
describe('the word a fence is opened with', () => {
  test.each([
    ['JavaScript', 'js javascript mjs cjs node'],
    ['TypeScript', 'ts typescript mts'],
    ['Python', 'py python python3 Python'],
    ['Ruby', 'rb ruby'],
    ['Rust', 'rs rust'],
    ['Go', 'go golang'],
    ['Kotlin', 'kt kts'],
    ['C#', 'cs csharp c#'],
    ['C++', 'c++ cpp hpp cuda'],
    ['C', 'c h'],
    ['Objective-C', 'objc objective-c'],
    ['Elixir', 'ex exs elixir'],
    ['Shell', 'sh bash zsh fish console shell-session'],
    ['PowerShell', 'ps1 powershell pwsh'],
    ['HTML', 'html htm hbs astro'],
    ['YAML', 'yml yaml helm compose k8s'],
    ['JSON', 'json json5 jsonc JSON'],
    ['Properties files', 'ini env dotenv systemd'],
    ['Terraform', 'tf terraform hcl'],
    ['Makefile', 'make makefile'],
    ['GraphQL', 'graphql gql'],
    ['Dockerfile', 'dockerfile docker Dockerfile'],
    ['ProtoBuf', 'proto protobuf'],
    ['diff', 'diff patch'],
    ['PostgreSQL', 'psql postgres'],
    ['Plain Text', 'plaintext text txt none nohighlight rst'],
    ['mermaid', 'mermaid'],
    [null, 'notalanguage rescript applescript gleam'],
  ])('is %s in ```%s', (language, words) => {
    for (const word of words.split(' ')) expect(languageFor(word), word).toBe(language)
  })
  test('names one language, and every stock spelling still counts', () => {
    const claimed = new Map<string, string>()
    for (const { name, alias } of languages)
      for (const word of alias) {
        expect(claimed.get(word) ?? name, word).toBe(name)
        claimed.set(word, name)
      }
    expect(new Set(languages.map((one) => one.name)).size).toBe(languages.length)
    for (const { name, alias } of stock)
      expect(languages.find((one) => one.name === name)?.alias, name).toEqual(expect.arrayContaining([...alias]))
    for (const [name, words] of Object.entries(SPELLINGS))
      for (const word of words) expect(languageFor(word), word).toBe(name)
  })
})
test('the run button is on JavaScript alone', () => {
  expect(RUN.every(isRunnableLanguage)).toBe(true)
  expect(['ts', 'python', 'node'].some(isRunnableLanguage)).toBe(false)
})
test('a clipped page may not choose the two fences that act without a press', () => {
  const fenced = (language: string) => htmlToMarkdown(`<pre data-language="${language}"><code>x</code></pre>`)
  for (const word of ['query', 'ai']) expect(fenced(word), word).toBe('```\nx\n```')
  for (const word of [...DIAGRAM_LANGUAGES, 'chart', ...RUN])
    expect(fenced(word), word).toBe(`\`\`\`${word}\nx\n\`\`\``)
})
