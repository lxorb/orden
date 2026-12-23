import js from '@eslint/js'
import svelte from 'eslint-plugin-svelte'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { check as checkModules, moduleOf, ROOT } from './scripts/modules.mjs'
import { floatingCommand } from './scripts/floating-command.mjs'
import { deepLists } from './scripts/deep-lists.mjs'
import { privateReach } from './scripts/private-reach.mjs'

const DIRECTIVE =
  /^\s*(?:eslint(?:-disable|-enable)?(?:-next-line|-line)?\s|global\s|@ts-(?:expect-error|ignore|nocheck|check)\b|@vitest-environment\s|prettier-ignore\b|svelte-ignore\s|@vite-ignore\s*$|[@#]__PURE__\s*$|__[A-Z_]+__\s*$|kept\s*$|\*\s*@(?:public|internal)\s*$|\/\s*<reference\s)/
const rule = (type, messages, create) => ({ meta: { type, schema: [], messages }, create })
const noComments = rule(
  'suggestion',
  { prose: 'No comments in code: a directive to a tool, or nothing.' },
  (context) => {
    const source = context.sourceCode
    const alone = (comment) => {
      const node = source.getNodeByRangeIndex(comment.range[0])
      return node?.type === 'BlockStatement' && node.body.length === 0
    }
    return {
      Program() {
        for (const comment of source.getAllComments())
          if (comment.type !== 'Shebang' && !DIRECTIVE.test(comment.value) && !alone(comment))
            context.report({ loc: comment.loc, messageId: 'prose' })
      },
      SvelteHTMLComment(node) {
        if (!DIRECTIVE.test(node.value)) context.report({ node, messageId: 'prose' })
      },
    }
  },
)
const noSpreadMath = rule(
  'problem',
  {
    spread: 'Math.min and Math.max over a spread throw past some 65,000 values in WebKit: reduce the array instead.',
  },
  (context) => {
    return {
      "CallExpression[callee.object.name='Math'][callee.property.name=/^(min|max)$/] > SpreadElement"(node) {
        context.report({ node, messageId: 'spread' })
      },
    }
  },
)
const noCopyAppend = rule(
  'problem',
  {
    copy: 'Copying a list to add one item to it makes building the map quadratic: push onto the list instead.',
  },
  (context) => {
    return {
      "CallExpression[callee.property.name='set'] > ArrayExpression.arguments"(node) {
        const [first, second] = node.elements
        const read = first?.type === 'SpreadElement' ? first.argument : null
        if (
          node.elements.length === 2 &&
          second?.type !== 'SpreadElement' &&
          read?.type === 'LogicalExpression' &&
          read.operator === '??' &&
          read.left.type === 'CallExpression' &&
          read.left.callee.type === 'MemberExpression' &&
          read.left.callee.property.name === 'get'
        ) {
          context.report({ node, messageId: 'copy' })
        }
      },
    }
  },
)
const NATIVE_PICKS = new Set(['date', 'time', 'datetime-local', 'month', 'week'])
function picksNatively(node, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return false
  seen.add(node)
  if ((node.type === 'Literal' || node.type === 'SvelteLiteral') && NATIVE_PICKS.has(node.value)) return true
  if (node.type === 'TemplateElement' && NATIVE_PICKS.has(node.value.cooked)) return true
  return Object.entries(node).some(
    ([key, value]) =>
      key !== 'parent' &&
      (Array.isArray(value) ? value.some((one) => picksNatively(one, seen)) : picksNatively(value, seen)),
  )
}
const ownPickers = rule(
  'problem',
  {
    select: 'A native <select> opens the system menu: use Select from the ui-controls api.',
    date: 'A native date or time input opens the system picker: use DateField or TimeField from the ui-controls api.',
  },
  (context) => {
    return {
      "SvelteElement[name.name='select']"(node) {
        context.report({ node, messageId: 'select' })
      },
      "SvelteElement[name.name='input'] > SvelteStartTag > SvelteAttribute[key.name='type']"(node) {
        if (node.value.some((one) => picksNatively(one))) context.report({ node, messageId: 'date' })
      },
      "CallExpression[callee.property.name='createElement'][arguments.0.value='select']"(node) {
        context.report({ node, messageId: 'select' })
      },
      "AssignmentExpression[left.property.name='type']"(node) {
        if (picksNatively(node.right)) context.report({ node, messageId: 'date' })
      },
      "CallExpression[callee.property.name='showPicker']"(node) {
        context.report({ node, messageId: 'date' })
      },
    }
  },
)
const caughtAwaits = rule(
  'problem',
  {
    caught:
      'A lazy part that fails to load leaves a hole: give {#await} a {:catch} with Unloaded from the ui-kit api, or wrap an ornament in quietly().',
    again:
      'An import() written in {#await} is never asked again: load it through held or retried from the ui-kit api, so Retry works.',
  },
  (context) => ({
    SvelteAwaitBlock({ expression, catch: caught }) {
      const quiet = expression.type === 'CallExpression' && expression.callee.name === 'quietly'
      const latched = expression.type === 'MemberExpression' && expression.property.name === 'asked'
      if (!caught && !quiet && !latched) context.report({ node: expression, messageId: 'caught' })
    },
    'SvelteAwaitBlock ImportExpression'(node) {
      const block = context.sourceCode.getAncestors(node).findLast((one) => one.type === 'SvelteAwaitBlock')
      if (node.range[0] >= block.expression.range[0] && node.range[1] <= block.expression.range[1])
        context.report({ node, messageId: 'again' })
    },
  }),
)
const TURN_HOLDERS = new Set(['inTurn', 'oneWriteAt'])
const PLATFORM = /(^|\/)platform\/src\/api$|^\.\/(locks|windows)$/
function variableOf(scope, name) {
  for (let at = scope; at; at = at.upper) {
    const found = at.set.get(name)
    if (found) return found
  }
  return null
}
const turnWrites = rule(
  'problem',
  {
    turn: 'A run in a turn writes through turn.write, so a window whose turn another window took while it was stuck writes nothing stale: take the turn and write through it.',
  },
  (context) => ({
    CallExpression(node) {
      const { callee } = node
      if (callee.type !== 'Identifier' || !TURN_HOLDERS.has(callee.name)) return
      const scope = context.sourceCode.getScope(node)
      const made = variableOf(scope, callee.name)?.defs[0]
      if (made?.type !== 'ImportBinding' || !PLATFORM.test(made.parent.source.value)) return
      const run = node.arguments[1]
      if (run?.type === 'Identifier' && variableOf(scope, run.name)?.defs[0]?.type === 'Parameter') return
      const turn =
        (run?.type === 'ArrowFunctionExpression' || run?.type === 'FunctionExpression') &&
        run.params[0]?.type === 'Identifier'
          ? context.sourceCode.getDeclaredVariables(run).find((one) => one.name === run.params[0].name)
          : null
      if (!turn?.references.length) context.report({ node: run ?? node, messageId: 'turn' })
    },
  }),
)
const EFFECTS = new Set(['$effect', '$effect.pre'])
function calleeName(callee) {
  if (callee.type === 'Identifier') return callee.name
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier'
  )
    return `${callee.object.name}.${callee.property.name}`
  return null
}
const effectImports = rule(
  'problem',
  {
    loose:
      'An effect starts this import and nothing can call off what it does once loaded: load it through whenLoaded from @orden/contracts and hand back its call-off from the effect when a late load must not land.',
  },
  (context) => {
    return {
      ImportExpression(node) {
        const loader = node.parent
        const call = loader.parent
        if (
          loader.type === 'ArrowFunctionExpression' &&
          loader.body === node &&
          call?.type === 'CallExpression' &&
          call.arguments[0] === loader &&
          calleeName(call.callee) === 'whenLoaded'
        )
          return
        for (let up = loader; up; up = up.parent) {
          if (up.type === 'CallExpression' && EFFECTS.has(calleeName(up.callee))) {
            context.report({ node, messageId: 'loose' })
            return
          }
        }
      },
    }
  },
)
const SETTLING = new Set([
  'tick',
  'flushSync',
  'Promise.resolve',
  'vi.dynamicImportSettled',
  'vi.advanceTimersByTimeAsync',
])
function settling(statement) {
  if (statement.type === 'BlockStatement') return statement.body.length > 0 && statement.body.every(settling)
  if (statement.type !== 'ExpressionStatement') return false
  const done = statement.expression.type === 'AwaitExpression' ? statement.expression.argument : statement.expression
  if (done.type === 'NewExpression') return done.callee.type === 'Identifier' && done.callee.name === 'Promise'
  return done.type === 'CallExpression' && SETTLING.has(calleeName(done.callee))
}
const timedWaits = rule(
  'problem',
  {
    sleep:
      'A test that sleeps a fixed time fails once the machine is slow: wait for the state with vi.waitFor, or use settle, elapse or idle from test/effects/settle.',
    turns: 'A fixed count of turns does not wait for what is still loading: await settle() from test/effects/settle.',
    advance:
      'Moving the fake clock while imports are still loading skips what they schedule: use elapse from test/effects/settle.',
  },
  (context) => {
    return {
      "CallExpression[callee.name='setTimeout']"(node) {
        const [done, delay] = node.arguments
        let around = node.parent
        while (around && !around.type.endsWith('FunctionExpression')) around = around.parent
        const given = around?.params[0]
        const promised = around?.parent.type === 'NewExpression' && around.parent.callee.name === 'Promise'
        if (!promised || done?.type !== 'Identifier' || done.name !== given?.name) return
        if (delay && !(delay.type === 'Literal' && delay.value === 0)) context.report({ node, messageId: 'sleep' })
      },
      "CallExpression[callee.object.name='vi'][callee.property.name='advanceTimersByTimeAsync']"(node) {
        context.report({ node, messageId: 'advance' })
      },
      ':matches(ForStatement, WhileStatement, DoWhileStatement)'(node) {
        if (settling(node.body)) context.report({ node, messageId: 'turns' })
      },
    }
  },
)
const CLOCKS = new Set(['performance.now', 'Date.now', 'process.hrtime', 'process.hrtime.bigint'])
const clockedLimits = rule(
  'problem',
  {
    elapsed:
      "Elapsed time measures the machine's load: count the work with calls, or compare with a run beside it through growth, linearly, awaitedGrowth or spent, all from scripts/growth. A hang needs no clock, the test's own timeout ends it.",
    bare: 'A number of milliseconds is the speed of one machine: compare spent with another spent of the same run.',
  },
  (context) => {
    const { sourceCode } = context
    const reads = (node) =>
      node?.type === 'CallExpression' && CLOCKS.has(sourceCode.getText(node.callee).replace(/\s/g, ''))
    const reading = (node) => {
      if (reads(node)) return true
      if (node.type !== 'Identifier') return false
      let scope = sourceCode.getScope(node)
      while (scope && !scope.set.has(node.name)) scope = scope.upper
      return scope?.set.get(node.name).references.some((one) => reads(one.writeExpr)) ?? false
    }
    const faked = /\b(?:useFakeTimers\(|CLOCKED\b)/.test(sourceCode.text)
    return {
      "BinaryExpression[operator='-']"(node) {
        if (!faked && reading(node.left) && reading(node.right)) context.report({ node, messageId: 'elapsed' })
      },
      "CallExpression[callee.property.name=/^toBeLess/][arguments.0.type='Literal'] CallExpression[callee.name='expect'] CallExpression[callee.name='spent']"(
        node,
      ) {
        context.report({ node, messageId: 'bare' })
      },
    }
  },
)
const MODULES = checkModules().modules.filter((one) => one.lang === 'ts')
const MODULE_FILES = MODULES.map((one) => `${one.dir}/**/*.{ts,svelte}`)
const ENDINGS = ['', '.ts', '.svelte.ts', '.svelte', '.js', '/index.ts']
function moduleOfSpecifier(from, specifier) {
  if (specifier.startsWith('.')) {
    const target = resolve(dirname(from), specifier)
    const file = ENDINGS.map((one) => target + one).find((one) => existsSync(one) && statSync(one).isFile()) ?? target
    return { module: moduleOf(file, MODULES), file, subpath: null }
  }
  if (!specifier.startsWith('@orden/')) return null
  const [, name, ...rest] = specifier.split('/')
  const module = MODULES.find((one) => one.packageName === `@orden/${name}`) ?? null
  return { module, file: null, subpath: rest.length > 0 ? rest.join('/') : null, name }
}
function eachImport(context, seen) {
  const from = context.filename
  const own = moduleOf(from, MODULES)
  if (!own) return {}
  const look = (node, specifier) => {
    if (typeof specifier !== 'string') return
    const found = moduleOfSpecifier(from, specifier)
    if (!found) return
    seen(node, specifier, own, found)
  }
  return {
    ImportDeclaration: (node) => look(node, node.source.value),
    ExportNamedDeclaration: (node) => node.source && look(node, node.source.value),
    ExportAllDeclaration: (node) => look(node, node.source.value),
    ImportExpression: (node) => node.source.type === 'Literal' && look(node, node.source.value),
  }
}
const noDeepImports = rule(
  'problem',
  {
    deep: "Import module '{{name}}' through its api ({{api}}), not {{what}}.",
  },
  (context) => {
    return eachImport(context, (node, specifier, own, found) => {
      const { module } = found
      if (!module || module === own) return
      const api = resolve(module.absolute, module.api)
      const past = found.file ? found.file !== api : found.subpath !== null
      if (past) {
        context.report({
          node,
          messageId: 'deep',
          data: { name: module.name, api: `${module.dir}/${module.api}`, what: specifier },
        })
      }
    })
  },
)
const STATIC_IMPORTS =
  /(?:^|[\n;}])[^\S\n]*(?:import|export)\s+(?!type\b)[^'"]*?\bfrom\s*['"](\.[^'"]*)['"]|(?:^|[\n;}])[^\S\n]*import\s*['"](\.[^'"]*)['"]/g
const evaluatedWithApi = new Map()
function withApi(module) {
  const known = evaluatedWithApi.get(module.absolute)
  if (known) return known
  const reached = new Set()
  const queue = [resolve(module.absolute, module.api)]
  while (queue.length > 0) {
    const file = queue.shift()
    if (reached.has(file) || !existsSync(file)) continue
    reached.add(file)
    for (const match of readFileSync(file, 'utf8').matchAll(STATIC_IMPORTS)) {
      const target = resolve(dirname(file), match[1] ?? match[2])
      const found = ENDINGS.map((one) => target + one).find((one) => existsSync(one) && statSync(one).isFile())
      if (found && moduleOf(found, MODULES) === module) queue.push(found)
    }
  }
  evaluatedWithApi.set(module.absolute, reached)
  return reached
}
const ownApi = rule(
  'problem',
  {
    own: "Module '{{own}}' evaluates this file while its api loads, so importing its own api ({{what}}) here reads names not yet there; import the file that holds them.",
  },
  (context) => {
    return eachImport(context, (node, specifier, own, found) => {
      if (found.module !== own || node.type === 'ImportExpression' || node.importKind === 'type') return
      const api = resolve(own.absolute, own.api)
      if (found.file !== api || context.filename === api) return
      if (withApi(own).has(context.filename)) {
        context.report({ node, messageId: 'own', data: { own: own.name, what: specifier } })
      }
    })
  },
)
const pendingImports = rule(
  'problem',
  {
    pending:
      "Module '{{own}}' imports {{what}}, which is not a module yet; reach it through a port or list '{{path}}' under pending in {{file}} until it is extracted.",
  },
  (context) => {
    return eachImport(context, (node, specifier, own, found) => {
      if (found.module || !found.file) return
      if (!found.file.startsWith(ROOT + sep) || found.file.includes(`${sep}node_modules${sep}`)) return
      const path = relative(ROOT, found.file).split(sep).join('/')
      if (own.pending.some((one) => path === one || path.startsWith(one))) return
      context.report({
        node,
        messageId: 'pending',
        data: { own: own.name, what: specifier, path, file: own.file },
      })
    })
  },
)
const declaredDependencies = rule(
  'problem',
  {
    undeclared:
      "Module '{{own}}' imports '{{target}}' without naming it in {{file}}; add it to dependsOn or drop the import.",
  },
  (context) => {
    return eachImport(context, (node, specifier, own, found) => {
      const target = found.module?.name ?? found.name ?? null
      if (!target || target === own.name) return
      if (!own.dependsOn.includes(target)) {
        context.report({
          node,
          messageId: 'undeclared',
          data: { own: own.name, target, file: own.file },
        })
      }
    })
  },
)
export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-before/**',
      '**/dist-profile/**',
      '**/dist-worker/**',
      '**/dist-handoff/**',
      '**/target/**',
      'apps/desktop/test/e2e/shots/**',
      '**/.wrangler/**',
      '.claude/**',
      'packaging/**',
      'apps/desktop/src-tauri/gen/**',
      'apps/desktop/src-tauri/crates/extensions/src/extensions/firefox/browser-polyfill.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  ...svelte.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        __ORDEN_BUILD__: 'readonly',
        __DRIVEABLE__: 'readonly',
        __APP_VERSION__: 'readonly',
        __RELEASE_NEWS__: 'readonly',
        __ORDEN_RELEASE__: 'readonly',
        __APP_COMMIT__: 'readonly',
        __CLAUDE_CODE__: 'readonly',
        __AI__: 'readonly',
        __WEB_BACKEND__: 'readonly',
        __ORDEN_APP__: 'readonly',
        __ORDEN_ICON_SETS__: 'readonly',
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.svelte'],
      },
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-non-null-assertion': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-var': 'error',
      'object-shorthand': 'error',
    },
  },
  {
    files: ['**/*.svelte'],
    rules: {
      '@typescript-eslint/no-confusing-void-expression': 'off',
    },
  },
  {
    files: ['apps/**/*.{ts,svelte}'],
    ignores: ['apps/desktop/src/lib/platform/src/motion.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'svelte/transition',
              importNames: ['blur', 'draw', 'fade', 'fly', 'scale', 'slide'],
              message: 'Take a transition from lib/motion: one that does not move leaves the layout alone.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.config.{js,ts,mjs}', 'scripts/**/*.{js,mjs,ts}', 'apps/cli/**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['scripts/**/*.{js,mjs,ts}', 'apps/cli/**/*.mjs'],
    rules: { 'no-console': 'off' },
  },
  {
    files: [
      'apps/desktop/public/*.js',
      'apps/desktop/src-tauri/crates/web/src/web_state/scripts/*.js',
      'apps/desktop/src-tauri/crates/web/src/web_tabs/*.js',
      'apps/desktop/src-tauri/crates/web/src/web_swipe.js',
      'apps/desktop/src-tauri/crates/web/src/web_pointer.js',
      'apps/desktop/src-tauri/crates/web/src/web_painted.js',
      'apps/desktop/src-tauri/crates/web/src/web_media.js',
      'apps/desktop/src-tauri/crates/web/src/web_lock.js',
      'apps/desktop/src-tauri/crates/web/src/web_bars.js',
      'apps/desktop/src-tauri/crates/web/src/web_pass.js',
      'apps/desktop/src-tauri/crates/web/src/web_tint.js',
      'apps/desktop/src-tauri/src/window_drag.js',
      'apps/desktop/src-tauri/crates/web/src/page_drag.js',
      'apps/desktop/src-tauri/crates/system/src/gpu.js',
      'apps/desktop/src-tauri/crates/web/src/page_scale.js',
      'apps/desktop/src-tauri/crates/web/src/keyboard_press.js',
      'apps/desktop/src-tauri/crates/web/src/keyboard_into.js',
      'apps/desktop/src-tauri/crates/web/src/page_scheme.js',
      'apps/desktop/src-tauri/crates/carry/src/kept.js',
      'apps/desktop/src-tauri/crates/carry/src/former.js',
      'apps/desktop/src-tauri/crates/agent-web/src/snapshot.js',
      'apps/desktop/src-tauri/crates/extensions/src/extensions/firefox/*.js',
      'apps/desktop/src-tauri/crates/extensions/src/extensions/popup_target.js',
      'apps/desktop/src-tauri/crates/mcp-client/tests/fake-server.mjs',
      'packages/editor/src/frame-script.js',
    ],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['apps/desktop/src-tauri/crates/extensions/src/extensions/firefox/*.js'],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.webextensions } },
  },
  {
    files: ['apps/desktop/src-tauri/crates/extensions/src/extensions/popup_target.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.webextensions,
        ...Object.fromEntries(
          ['ORDEN_CLOSES', 'ORDEN_ORIGIN', 'ORDEN_WINDOW', 'ORDEN_WANTED'].map((one) => [one, 'readonly']),
        ),
      },
    },
  },
  {
    files: ['apps/desktop/src/**/*.{ts,svelte}'],
    ignores: [
      '**/*.test.ts',
      'apps/desktop/src/App.svelte',
      'apps/desktop/src/lib/ai-chat/src/{quick,rewriting}.svelte.ts',
      'apps/desktop/src/lib/chats-client/src/view/Composer.svelte',
      'apps/desktop/src/lib/demo/src/talk.ts',
      'apps/desktop/src/lib/first-screen/src/first-screen.svelte.ts',
      'apps/desktop/src/lib/scratchpad/src/pad.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "ObjectExpression > Property[key.name='changes']",
          "CallExpression[callee.property.name='replaceSelection']",
        ].map((what) => ({
          selector: `CallExpression[callee.property.name='dispatch'] > ${what}`,
          message: 'Write in a note through later() or runHere() of @orden/editor: they know where the person is.',
        })),
      ],
    },
  },
  {
    files: ['services/sync/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          'AssignmentPattern > Identifier.right',
          'AssignmentExpression > Identifier.right',
          'Property > Identifier.value',
          'PropertyDefinition > Identifier.value',
        ].map((where) => ({
          selector: `${where}[name='fetch']`,
          message: 'Wrap a stored fetch: (input, init) => fetch(input, init).',
        })),
      ],
    },
  },
  {
    files: ['apps/desktop/src/**/*.{ts,svelte}'],
    ignores: [
      'apps/desktop/src/lib/accounts/**',
      'apps/desktop/src/lib/accounts-ui/src/DeleteAccount.svelte',
      'apps/desktop/src/lib/ai-providers/src/vault/test-device.ts',
      'apps/desktop/src/lib/chats-client/src/store.svelte.ts',
      'apps/desktop/src/lib/collab/src/rooms.svelte.ts',
      'apps/desktop/src/lib/space-kept/src/pushing.ts',
      'apps/desktop/src/lib/sync-base-ports.ts',
      'apps/desktop/src/lib/sync-client/src/papers-carrying.ts',
      'apps/desktop/src/lib/sync-store/src/sync.svelte.ts',
      'apps/desktop/src/lib/tasks-model/src/start.svelte.ts',
      'apps/desktop/src/lib/terminal/src/online/source.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "MemberExpression[object.name='account'][property.name='token']",
          "VariableDeclarator[init.name='account'] > ObjectPattern > Property[key.name='token']",
        ].map((selector) => ({
          selector,
          message: 'Ask through account.me or account.signIn: a token does not know that its person has left.',
        })),
      ],
    },
  },
  {
    files: ['**/*.test.ts', '**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'no-console': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "NewExpression[callee.name='URL'][arguments.1.object.type='MetaProperty'][arguments.0.value=/\\.(ts|js|mjs|svelte)$/]:not(MemberExpression > NewExpression.object)",
          message:
            'Name a file a test reads with join(import.meta.dirname, …): knip takes new URL(…, import.meta.url) for an entry and stops checking what the file exports.',
        },
      ],
    },
  },
  {
    plugins: {
      orden: {
        rules: {
          'no-comments': noComments,
          'no-spread-math': noSpreadMath,
          'no-copy-append': noCopyAppend,
          'no-deep-imports': noDeepImports,
          'declared-dependencies': declaredDependencies,
          'pending-imports': pendingImports,
          'own-api': ownApi,
          'effect-imports': effectImports,
          'timed-waits': timedWaits,
          'clocked-limits': clockedLimits,
          'own-pickers': ownPickers,
          'caught-awaits': caughtAwaits,
          'turn-writes': turnWrites,
          'private-reach': privateReach,
          'floating-command': floatingCommand,
          'deep-lists': deepLists,
        },
      },
    },
    rules: { 'orden/no-comments': 'error', 'orden/effect-imports': 'error' },
  },
  {
    files: ['apps/desktop/src/**/*.{ts,svelte}', 'packages/**/*.{ts,svelte}'],
    ignores: ['**/*.test.ts', '**/test/**'],
    rules: {
      'orden/own-pickers': 'error',
      'orden/caught-awaits': 'error',
      'orden/turn-writes': 'error',
      'orden/floating-command': 'error',
      'orden/deep-lists': 'error',
    },
  },
  {
    files: ['**/*.effect.test.ts', 'apps/desktop/test/effects/**/*.ts'],
    ignores: ['apps/desktop/test/effects/settle.ts'],
    rules: { 'orden/timed-waits': 'error' },
  },
  {
    files: ['**/*.test.ts'],
    rules: { 'orden/clocked-limits': 'error' },
  },
  {
    files: ['**/*.{test,long}.{ts,js,mjs}', '**/{test,tests}/**/*.{ts,js,mjs,svelte}'],
    rules: { 'orden/private-reach': 'error' },
  },
  {
    files: MODULE_FILES,
    ignores: ['**/*.test.ts', '**/test/**'],
    rules: {
      'orden/no-deep-imports': 'error',
      'orden/declared-dependencies': 'error',
      'orden/pending-imports': 'error',
      'orden/own-api': 'error',
    },
  },
  {
    ignores: [
      '**/*.test.ts',
      '**/test/**',
      'apps/desktop/src/lib/chats-client/**',
      'packages/chats/**',
      'services/sync/src/sync-server-chats/src/chats/**',
    ],
    rules: { 'orden/no-spread-math': 'error', 'orden/no-copy-append': 'error' },
  },
  {
    files: [
      'services/sync/src/sync-server-blog/src/math.ts',
      'services/sync/src/sync-server-blog/src/script.ts',
      'services/sync/src/sync-server-blog/src/style.ts',
      'packages/markdown/src/embeddable.ts',
    ],
    rules: { 'orden/no-comments': 'off' },
  },
)
