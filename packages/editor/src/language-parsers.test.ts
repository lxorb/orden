import { StringStream } from '@codemirror/language'
import { describe, expect, test } from 'vitest'
import { graphqlParser } from './graphql'
import { makefileParser } from './makefile'
import { mermaidParser } from './mermaid'
import { prismaParser } from './prisma'

const PARSERS = { graphql: graphqlParser, makefile: makefileParser, mermaid: mermaidParser, prisma: prismaParser }
type Name = keyof typeof PARSERS
function tokens(name: Name, code: string): [string, string | null][] {
  const parser = PARSERS[name]
  const state = parser.startState!(2) as never
  const out: [string, string | null][] = []
  for (const line of code.split('\n')) {
    const stream = new StringStream(line, 2, 2)
    while (!stream.eol()) {
      const start = stream.pos
      const type = parser.token(stream, state)
      if (stream.pos === start) throw new Error('token consumed nothing')
      const text = line.slice(start, stream.pos)
      if (text.trim()) out.push([text, type])
    }
  }
  return out
}
const DOCSTRING = '"""\nA user.\n"""\ntype User {'
const SOURCE = 'datasource db {\n  provider = "postgresql"\n  url = env("DB_URL")\n}'
describe('the words of a fence are coloured by what they are', () => {
  test.each<[Name, string, string, string | null]>([
    ['graphql', 'type User {', 'type', 'keyword'],
    ['graphql', 'fragment Fields on User {', 'on', 'keyword'],
    ['graphql', 'fragment Fields on User {', 'User', 'typeName'],
    ['graphql', '  posts: [Post!]!', 'Post', 'typeName'],
    ['graphql', '  posts: [Post!]!', 'posts', 'propertyName'],
    ['graphql', 'query Hero($id: ID!) {', '$id', 'variableName.special'],
    ['graphql', '  name @include(if: $yes)', '@include', 'variableName.function'],
    ['graphql', '# a comment', '# a comment', 'comment'],
    ['graphql', '  name(first: "abc")', '"abc"', 'string'],
    ['graphql', '  name(first: 10)', '10', 'number'],
    ['graphql', '  name(all: true)', 'true', 'atom'],
    ['graphql', DOCSTRING, 'A user.', 'string'],
    ['graphql', DOCSTRING, 'User', 'typeName'],
    ['prisma', 'model User {', 'model', 'definitionKeyword'],
    ['prisma', 'model User {', 'User', 'typeName'],
    ['prisma', '  author User?', 'author', 'propertyName'],
    ['prisma', '  posts Post[]', 'Post', 'typeName'],
    ['prisma', '  id Int @default(autoincrement())', '@default', 'variableName.function'],
    ['prisma', '  @@unique([a, b])', '@@unique', 'variableName.function'],
    ['prisma', SOURCE, 'provider', 'propertyName'],
    ['prisma', SOURCE, '"postgresql"', 'string'],
    ['prisma', SOURCE, 'env', null],
    ['prisma', '// a note', '// a note', 'comment'],
    ['prisma', '  active Boolean @default(true)', 'true', 'atom'],
    ['prisma', '  rank Int @default(3)', '3', 'number'],
    ['makefile', 'build: main.o', 'build', 'labelName'],
    ['makefile', '%.o: %.c', '%.o', 'labelName'],
    ['makefile', 'CFLAGS += -Wall', 'CFLAGS', 'propertyName'],
    ['makefile', 'CC = gcc', '=', 'operator'],
    ['makefile', 'x := $(dir $(FILE))', '$(dir $(FILE))', 'propertyName'],
    ['makefile', 'y := ${HOME}', '${HOME}', 'propertyName'],
    ['makefile', 'ifeq ($(OS),Windows_NT)', 'ifeq', 'keyword'],
    ['makefile', 'build: # the default', '# the default', 'comment'],
    ['makefile', 'build:\n\t$(CC) -o app main.c\n', '$(CC)', 'propertyName'],
    ['makefile', 'build:\n\t$(CC) -o app main.c\n', '-o', null],
    ['makefile', 'deploy:\n\techo "a: b" > out\n', 'echo', null],
    ['makefile', 'deploy:\n\techo "a: b" > out\n', '"a: b"', 'string'],
    ['makefile', 'a:\n\techo hi\nb: c\n', 'b', 'labelName'],
    ['mermaid', 'graph TD', 'graph', 'definitionKeyword'],
    ['mermaid', 'graph TD', 'TD', 'variableName'],
    ['mermaid', 'stateDiagram-v2', 'stateDiagram-v2', 'definitionKeyword'],
    ['mermaid', 'subgraph one', 'subgraph', 'keyword'],
    ['mermaid', 'A --> B', '-->', 'operator'],
    ['mermaid', 'A[1]', '[', 'bracket'],
    ['mermaid', 'A[1]', '1', 'number'],
    ['mermaid', 'A["a label"]', '"a label"', 'string'],
    ['mermaid', '%% a comment', '%% a comment', 'comment'],
  ])('%s: %j holds %j as %s', (name, code, word, wanted) => {
    expect(tokens(name, code).find(([text]) => text === word)?.[1]).toBe(wanted)
  })
  test('a mermaid node called graph stays a node', () => {
    expect(tokens('mermaid', 'graph TD\ngraph').at(-1)).toEqual(['graph', 'variableName'])
  })
  test.each(Object.keys(PARSERS) as Name[])('%s moves forward, whatever it is given', (name) => {
    for (const line of [
      '',
      '\t',
      '   ',
      '{}',
      '$',
      '$(',
      '@',
      '...',
      ':::',
      '//',
      '"""',
      '"unclosed',
      '「」',
      '?',
      '#',
    ])
      expect(() => tokens(name, line)).not.toThrow()
  })
})
