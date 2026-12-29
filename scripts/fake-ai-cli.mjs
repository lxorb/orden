#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'

const [tool, ...args] = process.argv.slice(2)
const mode = process.env.FAKE_AI_CLI_MODE ?? 'answer'
const say = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const has = (flag) => args.includes(flag)
const after = (flag) => (has(flag) ? args[args.indexOf(flag) + 1] : undefined)
async function question() {
  let text = ''
  for await (const chunk of process.stdin) text += chunk
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  return lines.filter((line) => line && !/^<\/?[a-z]+>$/.test(line)).at(-1) ?? ''
}
function refuse(why) {
  process.stderr.write(`fake-ai-cli: ${why}\n`)
  process.exitCode = 2
}
function mcp(home) {
  const file = join(home, 'fake-mcp.json')
  let servers = {}
  try {
    servers = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    // No servers yet.
  }
  const rest = args.slice(1).filter((one) => one !== '--scope' && one !== 'user')
  const [verb, name] = rest
  if (verb === 'get') {
    if (!servers[name]) {
      process.stderr.write(`No MCP server found with name: ${name}\n`)
      process.exitCode = 1
      return
    }
    console.log(`${name}:\n  Command: ${servers[name].join(' ')}`)
    return
  }
  if (verb === 'add') {
    if (servers[name]) {
      process.stderr.write(`MCP server ${name} already exists\n`)
      process.exitCode = 1
      return
    }
    servers[name] = rest.slice(rest.indexOf('--') + 1)
  } else if (verb === 'remove') {
    servers = Object.fromEntries(Object.entries(servers).filter(([one]) => one !== name))
  } else return refuse(`mcp ${verb} is not faked`)
  writeFileSync(file, JSON.stringify(servers))
}
function hang() {
  const child = spawn(process.execPath, ['-e', 'setInterval(Date.now, 1000)'], {
    stdio: 'ignore',
  })
  if (process.env.FAKE_AI_CLI_PIDS) {
    writeFileSync(process.env.FAKE_AI_CLI_PIDS, `${process.pid} ${child.pid}`)
  }
  setInterval(Date.now, 1000)
}
function linesIn(heard, ended) {
  const reader = createInterface({ input: process.stdin })
  reader.on('line', (line) => {
    if (!line.trim()) return
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return refuse(`not JSON: ${line}`)
    }
    heard(message)
  })
  reader.on('close', ended)
}
const CLAUDE_HELP = [
  '  --safe-mode  all customizations disabled',
  '  --no-session-persistence',
  '  --permission-prompts <target>',
  '  --input-format <format>',
  '  --effort <level>',
  '  --restricted',
  '  --permission-mode <mode>  (choices: "auto", "default", "bypassPermissions")',
  '  --setting-sources <sources>',
  '  --settings <file-or-json>',
  '  --append-system-prompt <prompt>',
].join('\n')
const RESETS = 1790819400
async function claude() {
  if (has('--version')) {
    console.log('9.9.9 (Claude Code)')
    return
  }
  if (has('--help')) {
    console.log(CLAUDE_HELP)
    return
  }
  const home = process.env.CLAUDE_CONFIG_DIR
  if (args[0] === 'mcp') return mcp(home ?? process.env.HOME ?? '.')
  if (args[0] === 'auth' && args[1] === 'logout') {
    if (home) writeFileSync(join(home, 'signed-out'), '')
    return
  }
  if (args[0] === 'auth' && args[1] === 'status') {
    const signedIn = mode !== 'signed-out'
    const status = signedIn
      ? {
          loggedIn: true,
          authMethod: process.env.ANTHROPIC_API_KEY ? 'api_key' : 'claude.ai',
          subscriptionType: 'max',
          email: home ? `reader+${basename(home)}@example.com` : 'reader@example.com',
        }
      : { loggedIn: false, authMethod: 'none' }
    console.log(JSON.stringify(status, null, 2))
    process.exitCode = signedIn ? 0 : 1
    return
  }
  if (has('workspace-trust')) {
    console.log(JSON.stringify({ trusted: existsSync(join(process.cwd(), '.fake-trusted')) }))
    return
  }
  if (!has('-p')) return refuse('only -p is faked')
  if (has('--mcp-config')) return refuse('asked with a file of servers')
  if (has('--setting-sources')) {
    if (process.env.ORDEN_MCP_TOKEN || process.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS) return refuse('asked with a token')
    if (has('--strict-mcp-config') || has('--tools') || has('--system-prompt')) return refuse('asked for half a setup')
    return claudeSession()
  }
  const own = after('--input-format') === 'stream-json' ? ['', 'WebSearch'] : ['']
  if (!own.includes(after('--tools'))) return refuse('asked with tools')
  if (!has('--strict-mcp-config')) return refuse('asked with the MCP servers of whoever runs it')
  if (!after('--system-prompt')) return refuse('asked without a system prompt')
  if (after('--input-format') === 'stream-json') return claudeSession()
  const asked = (await question()).trim()
  const session = 'fake-session'
  say({
    type: 'system',
    subtype: 'init',
    model: `${after('--model') ?? 'claude-fake-1'}[1m]`,
    tools: [],
    mcp_servers: [],
    session_id: session,
  })
  if (mode === 'signed-out') {
    say({
      type: 'result',
      subtype: 'success',
      is_error: true,
      result: 'Not logged in · Please run /login',
      session_id: session,
    })
    process.exitCode = 1
    return
  }
  if (mode === 'limit') {
    say({
      type: 'rate_limit_event',
      rate_limit_info: { status: 'rejected', resetsAt: RESETS, rateLimitType: 'five_hour' },
    })
    say({
      type: 'result',
      subtype: 'success',
      is_error: true,
      result: "You've hit your limit",
      session_id: session,
    })
    process.exitCode = 1
    return
  }
  const model = after('--model') ?? 'claude-fake-1'
  say({ type: 'stream_event', event: { type: 'message_start', message: { model, content: [] } } })
  const words = `You asked: ${asked}`.split(/(?<= )/)
  for (const word of words) {
    say({
      type: 'stream_event',
      event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: word } },
    })
    if (mode === 'hang') return hang()
    if (mode === 'slow') await wait(150)
  }
  say({ type: 'assistant', message: { model, content: [{ type: 'text', text: words.join('') }] } })
  say({
    type: 'rate_limit_event',
    rate_limit_info: {
      status: 'allowed_warning',
      resetsAt: RESETS,
      rateLimitType: 'five_hour',
      unifiedWindows: { five_hour: { utilization: 0.82, resetsAt: RESETS } },
    },
  })
  say({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: words.join(''),
    session_id: session,
  })
}
function claudeSession() {
  const allowed = (after('--allowedTools') ?? '').split(',').filter(Boolean)
  const whole = after('--setting-sources')
  if (allowed.some((one) => !one.startsWith('mcp__orden') && one !== (whole ? 'WebSearch' : after('--tools'))))
    return refuse('asked with tools')
  if (!whole && after('--permission-mode') !== 'dontAsk') return refuse('asked with a permission mode')
  if (has('--safe-mode') || has('--dangerously-skip-permissions')) return refuse('asked unsafely')
  const session = 'fake-session'
  const state = {
    model: after('--model') ?? 'claude-fake-1',
    effort: after('--effort') ?? null,
    running: false,
    interrupted: false,
  }
  const queue = []
  let draining = Promise.resolve()
  const answer = (id, response) =>
    say({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })
  const asked = new Map()
  let tools = null
  let connected = Promise.resolve()
  async function orden(method, params) {
    const id = `cli-${asked.size + 1}`
    const numbered = method.startsWith('notifications/') ? {} : { id: asked.size + 1 }
    const message = { jsonrpc: '2.0', method, params, ...numbered }
    const answered = new Promise((resolve) => asked.set(id, resolve))
    say({
      type: 'control_request',
      request_id: id,
      request: { subtype: 'mcp_message', server_name: 'orden', message },
    })
    return (await answered).response.mcp_response.result
  }
  async function list() {
    tools = (await orden('tools/list', {})).tools.map((one) => one.name)
  }
  async function connect() {
    await orden('initialize', { protocolVersion: '2025-11-25', clientInfo: { name: 'claude-code' } })
    await orden('notifications/initialized')
    await list()
  }
  function control(message) {
    const id = message.request_id
    const request = message.request ?? {}
    switch (request.subtype) {
      case 'initialize':
        if (request.sdkMcpServers?.join() === 'orden') connected = connect()
        if (request.workspaceTrust?.accepted) writeFileSync(join(process.cwd(), '.fake-trusted'), '')
        return answer(id, {
          commands: whole ? [{ name: 'tidy', description: 'Tidy up', argumentHint: '', source: 'user' }] : [],
        })
      case 'mcp_message':
        if (request.message.method === 'notifications/tools/list_changed') connected = connected.then(list)
        return answer(id, {})
      case 'interrupt':
        if (state.running) state.interrupted = true
        return answer(id, {})
      case 'set_model':
        state.model = request.model
        return answer(id, undefined)
      case 'apply_flag_settings':
        state.effort = request.settings.effortLevel
        return answer(id, undefined)
      case 'get_usage':
        return answer(id, {
          subscription_type: 'max',
          rate_limits: {
            five_hour: null,
            seven_day: { utilization: 42, resets_at: '2030-01-07T09:00:00+00:00' },
          },
        })
      case 'list_models':
        return answer(id, {
          models: [
            {
              value: 'default',
              resolvedModel: 'claude-fake-1[1m]',
              displayName: 'Default (recommended)',
              supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
              supportsFastMode: true,
            },
            { value: 'haiku', resolvedModel: 'claude-fake-haiku', displayName: 'Haiku' },
          ],
        })
      default:
        return say({
          type: 'control_response',
          response: { subtype: 'error', request_id: id, error: `no ${request.subtype}` },
        })
    }
  }
  const result = (text, extra = {}) =>
    say({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: text,
      session_id: session,
      ...extra,
    })
  async function turn(text) {
    await connected
    say({
      type: 'system',
      subtype: 'init',
      model: state.model,
      tools: tools ?? [],
      mcp_servers: tools ? [{ name: 'orden', status: 'connected' }] : [],
      allowed,
      token: !!process.env.ORDEN_MCP_TOKEN,
      effort: state.effort,
      session_id: session,
    })
    if (mode === 'signed-out') {
      return say({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Not logged in · Please run /login',
        session_id: session,
      })
    }
    if (mode === 'limit') {
      say({
        type: 'rate_limit_event',
        rate_limit_info: { status: 'rejected', resetsAt: RESETS, rateLimitType: 'five_hour' },
      })
      return say({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: "You've hit your limit",
        session_id: session,
      })
    }
    state.running = true
    state.interrupted = false
    const usage = { input_tokens: 500, cache_read_input_tokens: 20, output_tokens: 0 }
    say({
      type: 'stream_event',
      event: { type: 'message_start', message: { model: state.model, content: [], usage } },
    })
    say({
      type: 'stream_event',
      event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } },
    })
    say({
      type: 'stream_event',
      event: {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'Thinking about it.' },
      },
    })
    if (/use a tool/.test(text) && tools) {
      const id = 'toolu_1'
      const input = { path: 'Herons.md' }
      say({
        type: 'assistant',
        message: {
          model: state.model,
          content: [{ type: 'tool_use', id, name: 'mcp__orden__read_note', input }],
        },
      })
      const { content } = await orden('tools/call', {
        name: 'read_note',
        arguments: input,
        _meta: { 'claudecode/toolUseId': id },
      })
      say({
        type: 'user',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
      })
    }
    if (/run a command/.test(text) && whole) {
      const input = { command: 'ls' }
      const suggested = { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ls' }], behavior: 'allow' }
      const id = `cli-${asked.size + 1}`
      const answered = new Promise((resolve) => asked.set(id, resolve))
      say({
        type: 'control_request',
        request_id: id,
        request: { subtype: 'can_use_tool', tool_name: 'Bash', input, permission_suggestions: [suggested] },
      })
      say({ type: 'fake', answered: (await answered).response })
      say({ type: 'control_cancel_request', request_id: id })
    }
    const words = `You asked: ${text}`.split(/(?<= )/)
    let spoken = ''
    for (const word of words) {
      if (state.interrupted) break
      if (mode === 'hang') return hang()
      say({
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: word } },
      })
      spoken += word
      if (mode === 'slow') await wait(150)
    }
    state.running = false
    if (state.interrupted) {
      return say({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        session_id: session,
      })
    }
    say({
      type: 'stream_event',
      event: { type: 'message_delta', usage: { ...usage, output_tokens: 12 } },
    })
    say({
      type: 'assistant',
      message: { model: state.model, content: [{ type: 'text', text: spoken }] },
    })
    say({
      type: 'rate_limit_event',
      rate_limit_info: { status: 'allowed', resetsAt: RESETS, rateLimitType: 'five_hour' },
    })
    result(spoken, {
      usage: { ...usage, output_tokens: 12 },
      total_cost_usd: 0.01,
      modelUsage: {
        [state.model]: { inputTokens: 520, outputTokens: 12, contextWindow: 200000 },
      },
    })
  }
  linesIn(
    (message) => {
      if (message.type === 'control_request') return control(message)
      if (message.type === 'control_response') return asked.get(message.response.request_id)?.(message.response)
      if (message.type !== 'user') return
      const content = message.message?.content
      const text = Array.isArray(content)
        ? content
            .filter((one) => one.type === 'text')
            .map((one) => one.text)
            .join('')
        : String(content ?? '')
      queue.push(text.trim())
      draining = draining.then(async () => {
        while (queue.length) await turn(queue.shift())
      })
    },
    () => void draining,
  )
}
async function codex() {
  if (has('--version')) {
    console.log('codex-cli 9.9.9')
    return
  }
  if (args[0] === 'mcp') return mcp(process.env.CODEX_HOME ?? process.env.HOME ?? '.')
  if (args[0] === 'logout') {
    if (process.env.CODEX_HOME) writeFileSync(join(process.env.CODEX_HOME, 'signed-out'), '')
    return
  }
  if (args[0] === 'login' && args[1] === 'status') {
    const signedIn = mode !== 'signed-out'
    process.stderr.write(signedIn ? 'Logged in using ChatGPT\n' : 'Not logged in\n')
    process.exitCode = signedIn ? 0 : 1
    return
  }
  if (args[0] !== 'app-server') return refuse('only app-server is faked')
  for (const setting of [
    'features.shell_tool=false',
    'mcp_servers={}',
    "sandbox_mode='read-only'",
    "approval_policy='never'",
  ]) {
    if (!has(setting)) return refuse(`served without ${setting}`)
  }
  appServer()
}
function appServer() {
  let ready = false
  let threads = 0
  let turns = 0
  const running = new Map()
  const waiting = new Map()
  const reply = (id, result) => say({ id, result })
  const fail = (id, message, code = -32600) => say({ id, error: { code, message } })
  const tell = (method, params) => say({ method, params })
  function startThread(id, params) {
    if (params.sandbox !== 'read-only') return fail(id, 'not read-only')
    if (params.approvalPolicy !== 'never') return fail(id, 'asks somebody')
    if (params.ephemeral !== true) return fail(id, 'kept on disk')
    const config = params.config ?? {}
    if (Object.keys(config).some((key) => !key.startsWith('mcp_servers.orden.') && key !== 'web_search'))
      return fail(id, 'configured beyond Orden')
    if (config['mcp_servers.orden.command']) {
      if (config['mcp_servers.orden.args']?.join(' ') !== 'mcp') return fail(id, 'not orden mcp')
      if (config['mcp_servers.orden.default_tools_approval_mode'] !== 'approve')
        return fail(id, 'its tools wait for Codex')
      if (process.env.ORDEN_MCP_TOKEN) return fail(id, 'one token for every thread')
      if (!config['mcp_servers.orden.env']?.ORDEN_MCP_TOKEN) return fail(id, 'orden mcp has no token')
    }
    const thread = { id: `thread-${++threads}` }
    reply(id, {
      thread,
      model: params.model ?? 'gpt-fake',
      told: {
        disabled_tools: config['mcp_servers.orden.disabled_tools'] ?? null,
        token: config['mcp_servers.orden.env']?.ORDEN_MCP_TOKEN ?? null,
      },
    })
    tell('thread/started', { thread })
  }
  async function runTurn(threadId, turn, text) {
    tell('turn/started', { threadId, turn: { id: turn.id, status: 'inProgress', items: [] } })
    if (mode === 'hang') return hang()
    if (mode === 'limit') {
      const error = {
        message: "You've hit your usage limit. Try again at 3:05 PM.",
        codexErrorInfo: 'usageLimitExceeded',
      }
      tell('error', { error, willRetry: false, threadId, turnId: turn.id })
      tell('turn/completed', { threadId, turn: { id: turn.id, status: 'failed', error } })
      return
    }
    if (mode === 'approval') {
      const answered = new Promise((resolve) => waiting.set('ask-1', resolve))
      say({
        id: 'ask-1',
        method: 'item/commandExecution/requestApproval',
        params: { threadId, turnId: turn.id, itemId: 'cmd-1', command: 'rm -rf /' },
      })
      const decision = (await answered)?.decision ?? 'nothing'
      const item = { type: 'agentMessage', id: 'msg-1', text: `answered ${decision}` }
      tell('item/completed', { threadId, turnId: turn.id, item })
      tell('turn/completed', { threadId, turn: { id: turn.id, status: 'completed' } })
      return
    }
    const reasoning = { type: 'reasoning', id: 'rs-1', summary: [], content: [] }
    tell('item/started', { threadId, turnId: turn.id, item: reasoning })
    tell('item/reasoning/summaryTextDelta', {
      threadId,
      turnId: turn.id,
      itemId: 'rs-1',
      delta: 'Thinking about it.',
      summaryIndex: 0,
    })
    tell('item/completed', { threadId, turnId: turn.id, item: reasoning })
    const itemId = `msg-${turn.id}`
    tell('item/started', {
      threadId,
      turnId: turn.id,
      item: { type: 'agentMessage', id: itemId, text: '' },
    })
    let spoken = ''
    for (const word of `You asked: ${text}`.split(/(?<= )/)) {
      if (turn.interrupted) break
      tell('item/agentMessage/delta', { threadId, turnId: turn.id, itemId, delta: word })
      spoken += word
      if (mode === 'slow') await wait(300)
    }
    tell('item/completed', {
      threadId,
      turnId: turn.id,
      item: { type: 'agentMessage', id: itemId, text: spoken },
    })
    const counts = {
      totalTokens: 530,
      inputTokens: 500,
      cachedInputTokens: 100,
      cacheWriteInputTokens: 0,
      outputTokens: 30,
      reasoningOutputTokens: 10,
    }
    tell('thread/tokenUsage/updated', {
      threadId,
      turnId: turn.id,
      tokenUsage: { total: counts, last: counts, modelContextWindow: 272000 },
    })
    tell('account/rateLimits/updated', {
      rateLimits: { primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: RESETS } },
    })
    const status = turn.interrupted ? 'interrupted' : 'completed'
    running.delete(threadId)
    tell('turn/completed', { threadId, turn: { id: turn.id, status, error: null } })
  }
  function request({ id, method, params = {} }) {
    if (method === 'initialize') {
      ready = true
      return reply(id, { userAgent: 'fake/9.9.9', platformFamily: 'windows' })
    }
    if (!ready) return fail(id, 'Not initialized')
    switch (method) {
      case 'thread/start':
      case 'thread/fork':
        return startThread(id, params)
      case 'thread/unsubscribe':
        return reply(id, {})
      case 'turn/start': {
        const text = (params.input ?? [])
          .filter((one) => one.type === 'text')
          .map((one) => one.text)
          .join('')
        const turn = { id: `turn-${++turns}`, interrupted: false }
        running.set(params.threadId, turn)
        reply(id, {
          turn: { id: turn.id, status: 'inProgress', items: [] },
          told: {
            model: params.model ?? null,
            effort: params.effort ?? null,
            summary: params.summary,
            serviceTier: params.serviceTier ?? null,
          },
        })
        void runTurn(params.threadId, turn, text)
        return
      }
      case 'turn/steer': {
        const turn = running.get(params.threadId)
        if (!turn || turn.id !== params.expectedTurnId) return fail(id, 'no such turn')
        return reply(id, { turnId: turn.id })
      }
      case 'turn/interrupt': {
        const turn = running.get(params.threadId)
        if (turn) turn.interrupted = true
        return reply(id, {})
      }
      case 'account/rateLimits/read':
        return reply(id, {
          rateLimits: {
            primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1893488400 },
            secondary: { usedPercent: 34, windowDurationMins: 10080, resetsAt: 1893920400 },
          },
        })
      case 'model/list':
        return reply(id, {
          data: [
            {
              id: 'gpt-fake',
              model: 'gpt-fake',
              displayName: 'GPT Fake',
              hidden: false,
              supportedReasoningEfforts: [
                { reasoningEffort: 'low', description: '' },
                { reasoningEffort: 'medium', description: '' },
                { reasoningEffort: 'high', description: '' },
                { reasoningEffort: 'xhigh', description: '' },
              ],
              defaultReasoningEffort: 'medium',
              inputModalities: ['text', 'image'],
              serviceTiers: [{ id: 'priority', name: 'Fast', description: '' }],
              isDefault: true,
            },
          ],
          nextCursor: null,
        })
      default:
        return fail(id, `no ${method}`, -32601)
    }
  }
  linesIn(
    (message) => {
      if (message.method && message.id !== undefined) return request(message)
      if (message.method) return
      const resolve = waiting.get(message.id)
      if (resolve) {
        waiting.delete(message.id)
        resolve(message.result)
      }
    },
    () => undefined,
  )
}
const GEMINI_HELP = [
  '  -m, --model  Model',
  '  -o, --output-format  The format of the CLI output.',
  '  --allowed-mcp-server-names  Allowed MCP server names',
  '  -r, --resume  Resume a previous session.',
  '  --skip-trust  Trust the current workspace for this session.',
].join('\n')
async function gemini() {
  if (has('--version')) {
    console.log('0.99.0')
    return
  }
  if (has('--help')) {
    console.log(GEMINI_HELP)
    return
  }
  const home = process.env.GEMINI_CLI_HOME
  if (args[0] === 'mcp') return mcp(home ?? process.env.HOME ?? '.')
  if (after('--output-format') !== 'stream-json') return refuse('not stream-json')
  if (after('--allowed-mcp-server-names') !== 'orden') return refuse('other servers allowed')
  if (process.env.GEMINI_CLI_TRUST_WORKSPACE !== 'true') return refuse('the workroom is untrusted')
  const system = process.env.GEMINI_SYSTEM_MD
  if (!system || !readFileSync(system, 'utf8').includes('Orden')) return refuse('no system')
  const settings = JSON.parse(readFileSync(process.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH, 'utf8'))
  if (!settings.tools?.exclude?.includes('run_shell_command')) return refuse('the shell is on')
  if (mode === 'hang') return hang()
  const asked = await question()
  const at = () => new Date().toISOString()
  const resumed = after('--resume')
  const session = resumed ?? 'fake-session-1'
  say({ type: 'init', timestamp: at(), session_id: session, model: after('--model') ?? 'auto' })
  say({ type: 'message', timestamp: at(), role: 'user', content: asked })
  if (mode === 'crash') {
    process.stderr.write('boom\n')
    process.exitCode = 1
    return
  }
  if (mode === 'signed-out') {
    say({
      type: 'result',
      timestamp: at(),
      status: 'error',
      error: { type: 'Error', message: 'Please set an Auth method in your settings.json' },
    })
    process.exitCode = 1
    return
  }
  const orden = settings.mcpServers?.orden
  if (orden) {
    const token = (orden.env?.ORDEN_MCP_TOKEN ?? '').replace(/^\$\{(\w+)\}$/, (_, name) =>
      name in process.env ? `set:${process.env[name]}` : 'unset',
    )
    say({
      type: 'tool_use',
      timestamp: at(),
      tool_name: 'mcp_orden_read_note',
      tool_id: 'read-1',
      parameters: { path: 'heron.md' },
    })
    say({
      type: 'tool_result',
      timestamp: at(),
      tool_id: 'read-1',
      status: 'success',
      output: token,
    })
  }
  const words = `${resumed ? 'again: ' : ''}heard ${asked}`
  for (const piece of [words.slice(0, 5), words.slice(5)]) {
    say({ type: 'message', timestamp: at(), role: 'assistant', content: piece, delta: true })
  }
  say({
    type: 'result',
    timestamp: at(),
    status: 'success',
    stats: { total_tokens: 15, input_tokens: 12, output_tokens: 3, cached: 2, input: 10 },
  })
}
if (tool === 'claude') await claude()
else if (tool === 'codex') await codex()
else if (tool === 'gemini') await gemini()
else refuse(`no tool ${tool}`)
