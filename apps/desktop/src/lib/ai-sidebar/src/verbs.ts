import { isString, nameOf, shownName } from '../../platform/src/api'
import { list, record } from '../../ai-providers/src/api'
import { verbOf as bareName } from './chat-parts'

const VERBS: Record<string, string> = Object.fromEntries(
  Object.entries({
    Read: 'Read WebFetch read_note read_canvas note_screenshot read_pdf browser_read browser_snapshot browser_find browser_screenshot browser_console browser_network browser_downloads',
    Searched: 'search_notes Grep Glob WebSearch ToolSearch',
    Listed: 'list_notes list_spaces list_backlinks list_versions browser_tabs workspace_tabs bookmarks',
    Checked: 'get_context agent_status approval_status read_setting',
    Edited:
      'Edit NotebookEdit edit_note write_note append_note add_picture set_property set_task edit_canvas pdf_highlights',
    Created: 'Write create_note create_folder capture_to_note attach_agent_log',
    Moved: 'move_file',
    Deleted: 'trash_file',
    Restored: 'restore_version',
    Opened: 'browser_open browser_navigate browser_show',
    Clicked: 'browser_click browser_hover browser_drag browser_dialog',
    Typed: 'browser_type browser_fill_form browser_select browser_press browser_upload',
    Scrolled: 'browser_scroll',
    Waited: 'browser_wait agent_result',
    Closed: 'browser_close',
    Ran: 'Bash PowerShell browser_evaluate run_command run_terminal',
    Changed: 'write_setting',
    Delegated: 'run_agent Agent Task',
    Asked: 'question ask_reader',
  }).flatMap(([verb, names]) => names.split(' ').map((name) => [name, verb])),
)
export function verbOf(verb: string): string | null {
  return VERBS[bareName(verb)] ?? null
}
function host(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}
export function objectOf(args: unknown): string {
  const said = record(args)
  const first = (fields: string[]) =>
    fields.map((one) => said[one]).find((one): one is string => !!one && isString(one))
  const file = first(['path', 'file_path', 'notebook_path', 'to', 'from', 'note', 'file'])
  if (file) return shownName(nameOf(file))
  if (isString(said.url) && said.url) return host(said.url)
  const query = first(['query', 'pattern'])
  if (query) return `“${query.slice(0, 60)}”`
  const headers = list(said.questions).map((one) => record(one).header)
  const words =
    first(['command', 'title', 'name', 'skill', 'description', 'text', 'message']) ??
    headers.filter(isString).join(', ')
  return words.slice(0, 60)
}
export function answerIn(args: unknown, said: string): string {
  const { message } = record(args)
  if (!isString(message)) return said
  try {
    const { answer, dismissed } = record(JSON.parse(said))
    if (isString(answer)) return `${message}\n${answer}`
    return dismissed === true ? `${message}\nDismissed` : message
  } catch {
    return `${message}\n${said}`
  }
}
export function helperOf(part: { verb: string; result?: { text: string; agent?: string } | undefined }): string | null {
  const name = bareName(part.verb)
  if (name !== 'run_agent' && name !== 'agent_result') return null
  if (part.result?.agent) return part.result.agent
  return /"agent"\s*:\s*"([\w-]+)"/.exec(part.result?.text ?? '')?.[1] ?? null
}
