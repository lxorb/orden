const DESKTOP = 'apps/desktop/src/**/*.{ts,svelte}'
const LIB = 'apps/desktop/src/lib'
const UNHEARD =
  'agent-host,ai-chat,ai-sidebar,asking,canvas,chats-client,pages,pass-links,pass-sync,pass-ui,platform,protect,showcase,sync-client,sync-store,todo-app,todo-reminders,ui-controls,ui-kit,web-backend,web-tab,workspace'
const HEARD = {
  files: [`${LIB}/*/src/**/*.{ts,svelte}`],
  ignores: ['**/*.test.ts', '**/test/**/*.ts', `${LIB}/{${UNHEARD}}/**`],
}
const TESTS = ['**/*.test.ts', '**/test/**/*.ts']
const TEST = ['', '.object', '.callee.object', '.callee.object.object', '.callee.object.callee.object']
  .map((path) => `[callee${path}.name=/^(test|it)$/]`)
  .join(', ')
const IN_A_TEST = `CallExpression:matches(${TEST}) > :function`
const SKIPS = 'CallExpression[callee.property.name=/^(skipIf|runIf)$/]'
const API = '/^(\\.\\.\\/)+src\\/api(\\.ts)?$/'
const FROM_API = `ImportDeclaration[source.value=${API}]`
const MOCKING = ['apps/desktop/**/*.test.ts', 'apps/desktop/**/test/**/*.ts']
const FRONT = 'MemberExpression[property.name=/^active(Space|SpaceId|Root)$/]'
const IF_FOCUSED =
  "IfStatement:matches([test.name='focused'], :has(.test Identifier[name='focused'])) > .consequent CallExpression"
const SCROLLED = "MemberExpression[property.name='scrollTop']"
const LEFT = "BinaryExpression[operator='-']"
const TIMER = "CallExpression[callee.name='setTimeout']"
const AI_WRITES =
  "CallExpression:matches([callee.object.name='workspace'][callee.property.name='noteFrom'], [callee.object.name='notes'][callee.property.name=/^(write|edit|change)Note$/], [callee.name=/^(changeText|writeIfAbsent|replaceInNotes)$/])"
const LAWS = {
  'one-clock': {
    files: [DESKTOP, 'services/machine/src/**/*.ts'],
    ignores: [
      ...TESTS,
      `${LIB}/platform/src/timing.ts`,
      `${LIB}/chats-client/src/view/PollSheet.svelte`,
      `${LIB}/settings/src/RecentlyDeleted.svelte`,
    ],
    message:
      'Wait for a time of the clock with atMoment() of platform, for a length with oncePassed(), and ask sinceNow() how long has passed, sinceKept() for a moment that is kept: what is left by the clock grows without end when the clock is set back.',
    broken: {
      "BinaryExpression[operator='+'][left.callee.object.name='Date'][left.callee.property.name='now']":
        'const until = Date.now() + 5000',
      "BinaryExpression[operator='+'][left.callee.object.property.name='world'][left.callee.property.name='now']":
        'one.until = core.world.now() + wait',
      [`${LEFT}[right.callee.object.name='Date'][right.callee.property.name='now']`]: 'waited(until - Date.now())',
      [`${TIMER} > ${LEFT}[right.callee.object.name!='performance'][right.operator!='%']`]:
        'setTimeout(draw, next - now)',
      [`${TIMER} > :not(:function) ${LEFT}[right.callee.object.name!='performance'][right.operator!='%']`]:
        'setTimeout(draw, Math.max(0, next - now))',
    },
  },
  'one-note-reader': {
    files: ['packages/*/src/**/*.ts', DESKTOP, 'services/*/src/**/*.ts'],
    ignores: [
      ...TESTS,
      'apps/desktop/src/lib/editor-menu/src/editor-menu.ts',
      'apps/desktop/src/lib/import/src/roam.ts',
      'packages/editor/src/{commands,fence,mermaid,paste-place}.ts',
      'packages/editor/src/markdown/comment-state.ts',
      'packages/markdown/src/{comments,fences,from-html,index,links,streamed}.ts',
      'packages/scan/src/scan-note.ts',
      'packages/sync-core/src/diverge.ts',
    ],
    message: 'Ask rowsOf() of @orden/markdown/links: it alone knows where code, a comment and a formula begin and end.',
    broken: {
      'ImportSpecifier[imported.name=/^(?:CodeBlocks|NoteLines|closesFence|fenceMark)$/]':
        "import { fenceMark } from '@orden/markdown/fences'",
      'Literal[regex.pattern=/`{3}|~{3}|[`~]]?[{]3|%%/]': 'const FENCE = /^[`~]{3,}/',
      'CallExpression[callee.property.name=/^(?:endsWith|includes|indexOf|lastIndexOf|split|startsWith)$/] > Literal[value=/^(?:`{3}|~{3})/]':
        "const fenced = line.startsWith('```')",
    },
  },
  'one-copy': {
    files: ['packages/*/src/**/*.ts', DESKTOP, 'services/*/src/**/*.ts'],
    ignores: [
      ...TESTS,
      'apps/desktop/src/lib/{pass-sync,ui-controls}/src/clipboard.ts',
      'apps/desktop/src/lib/pass-links/src/link-page.ts',
      'packages/editor/src/clipboard.ts',
    ],
    message: 'Copy through CopyButton or copyText() of ui-controls: they say whether the words were copied.',
    broken: {
      "MemberExpression[property.name='writeText']": 'void navigator.clipboard.writeText(words)',
    },
  },
  'line-lead': {
    files: ['packages/*/src/**/*.ts', DESKTOP, 'services/*/src/**/*.ts'],
    ignores: [
      ...TESTS,
      'packages/markdown/src/{fences,from-html,front-matter-lines,lead,tasks}.ts',
      'packages/sync-core/src/{blocks,merged-on}.ts',
    ],
    message:
      'Ask @orden/markdown/lead how a line opens: it alone knows what a quote, a list marker, a box and a heading are.',
    broken: {
      'Literal[regex.pattern=/\\[(?:-[*+]{2}|[*+]-[*+]|[*+]{2}\\\\?-)|\\\\d(?:[+]|[{]1,9[}])[)]?(?:\\[[.][)]|\\[[)][.])|#[{]1,/]':
        'const ITEM = /^\\s*(?:[-*+]|\\d+[.)])\\s/',
    },
  },
  'front-takes': {
    files: [DESKTOP],
    ignores: TESTS,
    message:
      'What takes the keyboard because it is in front takes it through frontTakes() of ui-kit: it knows whether the person is writing in a field.',
    broken: {
      [`${IF_FOCUSED}[callee.property.name='focus'][callee.object.name!='focused']`]:
        '$effect(() => { if (focused && on) host.focus() })',
      [`${IF_FOCUSED}[callee.name='focusEditor']`]: 'if (focused) focusEditor()',
    },
  },
  'one-window': {
    files: [DESKTOP],
    ignores: [
      ...TESTS,
      `${LIB}/ai-sidebar/src/Conversation.svelte`,
      `${LIB}/chats-client/src/view/Timeline.svelte`,
      `${LIB}/reading/src/Reading.svelte`,
      `${LIB}/sidebar/src/Sidebar.svelte`,
      `${LIB}/time/src/landing.ts`,
      `${LIB}/windows/src/*.ts`,
    ],
    message:
      'Draw a long list through LongList of windows: it alone knows which rows are in view, and it keeps the one the keyboard is on.',
    broken: {
      [`AssignmentExpression[left.property.name!='scrollTop'] > ${SCROLLED}.right`]: 'top = box.scrollTop',
      [`AssignmentExpression[left.property.name!='scrollTop'] > :matches(ChainExpression, LogicalExpression).right ${SCROLLED}`]:
        'top = box?.scrollTop ?? 0',
    },
  },
  'note-writes': {
    files: [DESKTOP],
    ignores: [
      ...TESTS,
      'apps/desktop/src/App.svelte',
      'apps/desktop/src/lib/ai-chat/src/{quick,rewriting}.svelte.ts',
      'apps/desktop/src/lib/chats-client/src/view/Composer.svelte',
      'apps/desktop/src/lib/demo/src/talk.ts',
      'apps/desktop/src/lib/first-screen/src/first-screen.svelte.ts',
      'apps/desktop/src/lib/scratchpad/src/pad.ts',
    ],
    message: 'Write in a note through later() or runHere() of @orden/editor: they know where the person is.',
    broken: {
      "CallExpression[callee.property.name='dispatch'] > ObjectExpression > Property[key.name='changes']":
        'view.dispatch({ changes: [] })',
      "CallExpression[callee.property.name='dispatch'] > CallExpression[callee.property.name='replaceSelection']":
        "view.dispatch(view.state.replaceSelection('a'))",
    },
  },
  swallowed: {
    ...HEARD,
    message:
      'A failure goes to the one who asked or to quietly(), which logs it: name the error and use it. What only reads words that are already here is asked with tried(), and "not readable" is its answer.',
    broken: {
      'CatchClause[param=null]': 'try { go() } catch { stay() }',
      'CatchClause[param.name=/^_/]': 'try { go() } catch (_error) { stay() }',
      "CallExpression[callee.property.name='catch'] > :function[params.length=0]": 'going.catch(() => null)',
      "CallExpression[callee.property.name='catch'] > :function > Identifier.params[name=/^_/]":
        'going.catch((_error) => null)',
      "CallExpression[callee.property.name='then'][arguments.1.params.length=0]": 'going.then(landed, () => null)',
      "CallExpression[callee.property.name='then'][arguments.1.params.0.name=/^_/]":
        'going.then(landed, (_error) => null)',
    },
  },
  'account-in-time': {
    files: [DESKTOP],
    ignores: [...TESTS, 'apps/desktop/src/lib/demo/src/run.ts'],
    message: 'Ask the account with fetchInTime(), BYTES_WITHIN for a file: a plain fetch may never end.',
    broken: {
      "CallExpression[callee.name='fetch'] > TemplateLiteral > Identifier[name='BASE']": 'fetch(`${BASE}/v1/me`)',
    },
  },
  'one-storage': {
    files: ['**/*.{ts,svelte}'],
    ignores: [...TESTS, '**/test-*.ts', 'apps/desktop/src/lib/storage/src/storage.ts'],
    message: 'Keep it through stored.ts of platform: what goes past its table is gone when the power is.',
    broken: {
      "Identifier[name='localStorage']": "localStorage.setItem('orden:font', 'Lato')",
    },
  },
  'account-token': {
    files: [DESKTOP],
    ignores: [
      ...TESTS,
      'apps/desktop/src/lib/accounts/**',
      'apps/desktop/src/lib/ai-providers/src/vault/test-device.ts',
      'apps/desktop/src/lib/terminal/src/online/source.ts',
    ],
    message: 'Ask through account.me or account.signIn: a token does not know that its person has left.',
    broken: {
      "MemberExpression[object.name='account'][property.name='token']": 'send(account.token)',
      "VariableDeclarator[init.name='account'] > ObjectPattern > Property[key.name='token']":
        'const { token } = account',
    },
  },
  'ime-keys': {
    files: [DESKTOP, 'packages/editor/src/**/*.ts'],
    ignores: TESTS,
    message:
      'Ask imeTook() of @orden/editor/ime: an Android keyboard is always composing, so isComposing is true for an Enter that is meant. A plain field asks nothing, it never hears a key that the input method took.',
    broken: {
      "MemberExpression[property.name='isComposing']": 'event.isComposing',
      "ObjectPattern > Property[key.name='isComposing']": 'const { isComposing } = event',
    },
  },
  'bare-ears': {
    files: ['apps/desktop/src/**/*.svelte'],
    message:
      'Listen with onX in the markup or through hear() of the ui-kit api, and hand on what it returns: that is the only way a listener is let go of again.',
    broken: {
      'CallExpression[callee.property.name=/^(add|remove)EventListener$/]': "window.addEventListener('blur', left)",
      'CallExpression[callee.name=/^(add|remove)EventListener$/]': "addEventListener('blur', left)",
      'ExpressionStatement > CallExpression[callee.name=/^(hear|together)$/]': 'hear(window, { blur: left })',
      "UnaryExpression[operator='void'] > CallExpression[callee.name=/^(hear|together)$/]":
        'void together(hear(window, { blur: left }))',
    },
  },
  'one-wheel': {
    files: [DESKTOP],
    ignores: [...TESTS, `${LIB}/{back-swipe,camera}/src/**`, `${LIB}/tab-strip/src/Tabs.svelte`],
    message:
      'Take the wheel through cameraWheel() of camera: it settles once per gesture what the wheel does. What only scrolls is left to the engine.',
    broken: {
      "CallExpression[callee.property.name='addEventListener'][arguments.0.value='wheel'] > ObjectExpression > Property[key.name='passive'][value.value=false]":
        "self.addEventListener('wheel', turned, { passive: false })",
      "CallExpression[callee.name='hear'][arguments.2.properties.0.value.value=false] > ObjectExpression > Property[key.name='wheel']":
        'const unheard = hear(box, { wheel: turned }, { passive: false })',
      ":function[params.0.typeAnnotation.typeAnnotation.typeName.name='WheelEvent'] CallExpression[callee.property.name='preventDefault']":
        'const turned = (event: WheelEvent) => event.preventDefault()',
      "SvelteAttribute[key.name=/^onwheel/] CallExpression[callee.property.name='preventDefault']":
        '<div onwheel={(event) => event.preventDefault()}></div>',
    },
  },
  'pass-heard': {
    files: [`${LIB}/pass-{sync,ui}/src/**/*.{ts,svelte}`],
    ignores: TESTS,
    message: 'Await what Pass is asked to write, or hand it to orSaid(): one that fails is said, never dropped.',
    broken: {
      "UnaryExpression[operator='void'] > CallExpression[callee.object.name='pass'][callee.property.name!='start']":
        'void pass.trash(ids)',
      "UnaryExpression[operator='void'] > CallExpression[callee.object.property.name='store']":
        'void this.store.trash(ids)',
      "CallExpression[callee.name='unawaited'] > CallExpression[callee.object.name='pass']":
        'unawaited(pass.trash(ids))',
      "CallExpression[callee.name='unawaited'] > CallExpression[callee.object.property.name='store']":
        'unawaited(this.store.trash(ids))',
    },
  },
  'stored-fetch': {
    files: ['services/sync/src/**/*.ts'],
    ignores: TESTS,
    message: 'Wrap a stored fetch: (input, init) => fetch(input, init).',
    broken: {
      "AssignmentPattern > Identifier.right[name='fetch']": 'function f(ask = fetch) {}',
      "AssignmentExpression > Identifier.right[name='fetch']": 'this.ask = fetch',
      "Property > Identifier.value[name='fetch']": 'const ports = { ask: fetch }',
      "PropertyDefinition > Identifier.value[name='fetch']": 'class Port { ask = fetch }',
    },
  },
  'typed-surfaces': {
    files: [DESKTOP],
    ignores: TESTS,
    message: 'A surface has the type its name has in the api of surfaces: correct that type and drop the cast.',
    broken: {
      'TSAsExpression CallExpression[callee.name=/^(surfaceLoad|registerSurfaces)$/]': "surfaceLoad('web') as Web",
      "TSAsExpression CallExpression[callee.object.name='registry'][callee.property.name='load']":
        "registry.load('web') as Web",
      "CallExpression[callee.name='registerSurfaces'] TSAsExpression": 'registerSurfaces({ web: web as never })',
      "TSAsExpression CallExpression[callee.name='from'][arguments.0.type='Literal']": "held(from('web') as Web)",
    },
  },
  'front-fallback': {
    files: [DESKTOP, 'packages/contracts/src/**/*.ts'],
    ignores: TESTS,
    message:
      'What was asked for by its id or its path is found, or it is not: the space in front never stands in for it. Who starts from there says HERE of @orden/contracts, or asks before it looks.',
    broken: {
      [`LogicalExpression[operator=/^(\\?\\?|\\|\\|)$/] > ${FRONT}.right`]:
        'const one = space ?? workspace.activeSpace',
      [`LogicalExpression[operator=/^(\\?\\?|\\|\\|)$/] > ChainExpression.right > ${FRONT}`]:
        'const root = found?.root ?? view?.activeRoot',
      [`LogicalExpression[operator=/^(\\?\\?|\\|\\|)$/] > ChainExpression.right > MemberExpression > ${FRONT}`]:
        'const root = found?.root ?? workspace.activeSpace?.root',
      [`LogicalExpression[operator=/^(\\?\\?|\\|\\|)$/] > MemberExpression.right > ${FRONT}`]:
        'const root = found?.root ?? workspace.activeSpace.root',
      [`LogicalExpression[operator=/^(\\?\\?|\\|\\|)$/] > MemberExpression.right > TSNonNullExpression > ${FRONT}`]:
        'const root = found?.root ?? workspace.activeSpace!.root',
      'LogicalExpression[operator=/^(\\?\\?|\\|\\|)$/] > Identifier.right[name=/^(HERE|active(Space|SpaceId|Root))$/]':
        'const space = found ?? activeSpace',
      [`AssignmentExpression[operator=/^(\\?\\?|\\|\\|)=$/] > ${FRONT}.right`]: 'space ??= workspace.activeSpace',
      [`AssignmentExpression[operator=/^(\\?\\?|\\|\\|)=$/] > ChainExpression.right > MemberExpression > ${FRONT}`]:
        'root ??= workspace.activeSpace?.root',
      [`AssignmentPattern > ${FRONT}.right`]: 'function f(space = workspace.activeSpace) {}',
      [`AssignmentPattern > ChainExpression.right > MemberExpression > ${FRONT}`]:
        'function f(root = workspace.activeSpace?.root) {}',
    },
  },
  'top-await': {
    files: [DESKTOP, 'packages/*/src/**/*.{ts,svelte}'],
    ignores: [...TESTS, '**/*.drive.ts', 'apps/desktop/src/*.ts', 'apps/desktop/src/open/*.ts'],
    message:
      'Import what the file needs: when what it awaits at its top fails to load once, every later import of the file fails until a reload. A module that startup evaluates offers the rest in src/late.ts.',
    broken: {
      'AwaitExpression:not(:function AwaitExpression)': "const { late } = await import('./late')",
      'ForOfStatement[await=true]:not(:function ForOfStatement)': 'for await (const one of all) one()',
    },
  },
  'sought-words': {
    files: ['**/src/**/*.{ts,svelte}'],
    ignores: TESTS,
    message: 'Seek words with sought() of @orden/markdown/words: it reads curly quotes and long dashes as well.',
    broken: {
      'CallExpression[callee.property.name=/^(includes|indexOf)$/][callee.object.callee.property.name=/^to(Locale)?LowerCase$/][arguments.0.type!=/Literal$/]':
        'name.toLowerCase().includes(typed)',
    },
  },
  'marked-ai': {
    files: [`${LIB}/{ai-*,agent-host}/src/**/*.{ts,svelte}`],
    ignores: TESTS,
    message:
      'What an AI wrote has an icon in the history of its person: put it in a note with typedOver(…, byAi(name)), and tell any other write with wroteWithAi() or markOwn() in the same function.',
    broken: {
      "CallExpression[callee.name='typedOver']:not(:has(> CallExpression[callee.name='byAi']))":
        'typedOver(place, answer)',
      [`${AI_WRITES}:not(:function:has(CallExpression[callee.name=/^(wroteWithAi|markOwn|marked)$/]) CallExpression)`]:
        'const save = (text) => workspace.noteFrom(text, root)',
    },
  },
  'stand-ins': {
    files: MOCKING,
    message:
      'In a test a mock of our own module is the real one with only what the factory says changed (apps/desktop/test/real.ts): say that alone, or fake the call below it.',
    broken: {
      "CallExpression[callee.object.name='vi'][callee.property.name=/^(mock|doMock)$/][arguments.0.value=/^(\\.|@orden)/] SpreadElement > AwaitExpression > CallExpression[callee.name=/original|actual/i]":
        "vi.mock('../../platform/src/tauri', async (original) => ({ ...(await original()), isNative: true }))",
    },
  },
  'own-storage': {
    files: TESTS,
    message:
      'Every test has an empty localStorage of its own: put what it starts with there, spy on it to make it refuse, or give a second window memoryStorage() from apps/desktop/test/storage.ts.',
    broken: {
      "CallExpression[callee.property.name='stubGlobal'][arguments.0.value='localStorage'][arguments.1.type='ObjectExpression']":
        "vi.stubGlobal('localStorage', { getItem: () => null })",
    },
  },
  'read-by-path': {
    files: TESTS,
    message:
      'Name a file a test reads with join(import.meta.dirname, …): knip takes new URL(…, import.meta.url) for an entry and stops checking what the file exports.',
    broken: {
      "NewExpression[callee.name='URL'][arguments.1.object.type='MetaProperty'][arguments.0.value=/\\.(ts|js|mjs|svelte)$/]:not(MemberExpression > NewExpression.object)":
        "read(new URL('./a.ts', import.meta.url))",
    },
  },
  'fakes-api': {
    files: ['**/test/fakes.ts', '**/test/sim/**/*.ts'],
    ignores: ['**/*.test.ts'],
    message:
      'Take a value from the file that holds it: a test that replaces the api by these stand-ins would wait for itself and never end. A type may come from the api.',
    broken: {
      [`${FROM_API}[importKind='value'] > ImportSpecifier[importKind='value']`]: "import { Store } from '../src/api'",
      [`${FROM_API} > ImportNamespaceSpecifier`]: "import * as real from '../src/api'",
      [`ImportExpression[source.value=${API}]`]: "void import('../src/api')",
      [`ExportAllDeclaration[source.value=${API}]`]: "export * from '../src/api'",
      [`ExportNamedDeclaration[exportKind='value'][source.value=${API}]`]: "export { Store } from '../src/api'",
      [`${FROM_API}[importKind='value'][specifiers.length=0]`]: "import '../src/api'",
    },
  },
  'lost-in-then': {
    files: [DESKTOP, 'packages/*/src/**/*.ts'],
    ignores: TESTS,
    message:
      'Give import().then() one function: the build puts it inside the door that fetches a lost part again, and a second function there takes the loss before the door hears of it.',
    broken: {
      "CallExpression[callee.object.type='ImportExpression'][callee.property.name='then'][arguments.length=2]":
        "void import('./part').then((one) => one.start(), quietly)",
    },
  },
  'empty-passes': {
    files: ['**/*.{test,long,drive}.ts'],
    message:
      'A test passes only by what it checks: throw where something is missing, give each case a test of its own, and leave one out only by process.platform.',
    broken: {
      [`${IN_A_TEST} ReturnStatement[argument=null]:not(${IN_A_TEST} :function ReturnStatement)`]:
        "test.each(all)('a', () => { if (!tool) return })",
      [`${SKIPS}:not([arguments.0.type='BinaryExpression'][arguments.0.left.object.name='process'][arguments.0.left.property.name='platform'])`]:
        "suite.skipIf(process.platform === 'win32' || !tool)('a', () => {})",
      [`VariableDeclarator > ${SKIPS}`]: "const linux = suite.runIf(process.platform === 'linux')",
    },
  },
}
export const syntaxRules = Object.fromEntries(
  Object.entries(LAWS).map(([name, { message, broken }]) => [
    name,
    {
      meta: { type: 'problem', schema: [], messages: { law: message } },
      create: (context) =>
        Object.fromEntries(
          Object.keys(broken).map((selector) => [selector, (node) => context.report({ node, messageId: 'law' })]),
        ),
    },
  ]),
)
export const syntaxBlocks = Object.entries(LAWS).map(([name, { files, ignores = [] }]) => ({
  files,
  ignores,
  rules: { [`orden/${name}`]: 'error' },
}))
export const syntaxBroken = Object.entries(LAWS).flatMap(([name, { broken }]) =>
  Object.values(broken).map((code) => ({ name, code })),
)
