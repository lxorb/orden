import { matches, perFile } from '../per-file.mjs'

const AWAY = /^apps\/desktop\/src-tauri\/patches\/|(?:^|\/)(?:target|node_modules|dist|build)\//
const KINDS: [RegExp, RegExp[]][] = [
  [
    /\.(?:[cm]?[jt]sx?|svelte|css|html)$/,
    [
      /(?:\/\/|\/\*\*?|<!--)\s*(?:eslint(?:-disable|\s)|@ts-expect-error|@ts-ignore|@ts-nocheck|svelte-ignore|prettier-ignore|@vite-ignore)/g,
      /\b(?:test|it|describe)(?:\.(?:concurrent|sequential))*\.(?:skip|todo|fails|only|skipIf|runIf)\b/g,
      /\b(?:ctx|context)\.skip\s*\(/g,
    ],
  ],
  [
    /\.rs$/,
    [
      /#!?\[\s*(?:cfg_attr\s*\([^\]]*?\b)?(?:allow|expect)\s*\(/g,
      /#\[\s*(?:cfg_attr\s*\([^\]]*?\b)?ignore\b/g,
      /#!?\[\s*rustfmt::skip\b/g,
      /^( *)(?:#\[(?:tokio::)?test\]|macro_rules!).*\n(?:(?!\1\}).*\n)*?(?:.*[{>])? *return(?=[;,]| \})/gm,
    ],
  ],
  [
    /\.py$/,
    [
      /#\s*(?:noqa|type:\s*ignore|pyright:\s*ignore|pylint:\s*disable)/g,
      /@unittest\.(?:skip\w*|expectedFailure)\b|\.skipTest\s*\(|pytest\.(?:mark\.(?:skip\w*|xfail)|skip\s*\()/g,
    ],
  ],
  [/\.kts?$/, [/@(?:file:)?Suppress(?:Lint)?\s*\(/g]],
  [/\.swift$/, [/swiftlint:disable/g]],
]

const marks = (path: string) => KINDS.find(([files]) => files.test(path))?.[1] ?? []

export const silenced = (text: string, path: string) => matches(text, marks(path)) as number
export const count = () => perFile(['.'], silenced, (path: string) => !AWAY.test(path) && marks(path).length > 0)
