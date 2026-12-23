import CirclePlay from 'lucide/dist/esm/icons/circle-play.mjs'
import ArrowDownWideNarrow from 'lucide/dist/esm/icons/arrow-down-wide-narrow.mjs'
import ArrowUpNarrowWide from 'lucide/dist/esm/icons/arrow-up-narrow-wide.mjs'
import Asterisk from 'lucide/dist/esm/icons/asterisk.mjs'
import Calculator from 'lucide/dist/esm/icons/calculator.mjs'
import Calendar from 'lucide/dist/esm/icons/calendar.mjs'
import CircleDot from 'lucide/dist/esm/icons/circle-dot.mjs'
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs'
import Clock from 'lucide/dist/esm/icons/clock.mjs'
import Coins from 'lucide/dist/esm/icons/coins.mjs'
import Columns3 from 'lucide/dist/esm/icons/columns-3.mjs'
import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
import File from 'lucide/dist/esm/icons/file.mjs'
import Flag from 'lucide/dist/esm/icons/flag.mjs'
import Gauge from 'lucide/dist/esm/icons/gauge.mjs'
import Globe from 'lucide/dist/esm/icons/globe.mjs'
import Hash from 'lucide/dist/esm/icons/hash.mjs'
import IdCard from 'lucide/dist/esm/icons/id-card.mjs'
import Link from 'lucide/dist/esm/icons/link.mjs'
import List from 'lucide/dist/esm/icons/list.mjs'
import ListChecks from 'lucide/dist/esm/icons/list-checks.mjs'
import Mail from 'lucide/dist/esm/icons/mail.mjs'
import MousePointerClick from 'lucide/dist/esm/icons/mouse-pointer-click.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Percent from 'lucide/dist/esm/icons/percent.mjs'
import Phone from 'lucide/dist/esm/icons/phone.mjs'
import Pilcrow from 'lucide/dist/esm/icons/pilcrow.mjs'
import Plus from 'lucide/dist/esm/icons/plus.mjs'
import Sigma from 'lucide/dist/esm/icons/sigma.mjs'
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs'
import Snowflake from 'lucide/dist/esm/icons/snowflake.mjs'
import SquareCheck from 'lucide/dist/esm/icons/square-check.mjs'
import SquareFunction from 'lucide/dist/esm/icons/square-function.mjs'
import Tag from 'lucide/dist/esm/icons/tag.mjs'
import Timer from 'lucide/dist/esm/icons/timer.mjs'
import Type from 'lucide/dist/esm/icons/type.mjs'
import type { IconNode } from 'lucide'
import {
  type Base,
  DEFAULT_SUMMARIES,
  held,
  idRepairs,
  inBase,
  isButton,
  readRollup,
  reverseFormula,
  type Row,
} from '@orden/bases'
import { region } from '../../platform/src/api'
import { DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
import { asOneUndo, writeEach } from './act'
import {
  bare,
  columnsOf,
  displayName,
  type Editor,
  editorOf,
  formatOf,
  isNoteProperty,
  knownProperties,
  optionsAt,
  reverseOffers,
} from './columns'
import {
  freeFormulaName,
  hideColumn,
  setBaseOrden,
  setFormula,
  setOptions,
  setProperty,
  setSort,
  setSummary,
  setViewOrden,
  showColumn,
} from './edit'
import { FORMATS } from './format'
import type { Kit } from './kit'
import { optionsFor, valuesOf } from './options'
import { propertyName, summaryName } from './words'

export const EDITOR_ICONS: Record<Editor, IconNode> = {
  text: Type,
  words: Pilcrow,
  number: Hash,
  date: Calendar,
  time: Clock,
  duration: Timer,
  checkbox: SquareCheck,
  list: List,
  priority: Flag,
  status: CircleDot,
  select: Tag,
  button: MousePointerClick,
  none: Columns3,
}
function columnIcon(base: Base, column: string, rows: readonly Row[]): IconNode {
  if (column.startsWith('formula.')) return SquareFunction
  if (column.startsWith('file.')) return File
  if (base.orden.id?.property === bare(column)) return IdCard
  return EDITOR_ICONS[editorOf(base, column, rows)]
}
function formatIcon(format: string): IconNode {
  if (format.startsWith('currency:')) return Coins
  switch (format) {
    case 'number':
      return Hash
    case 'percent':
      return Percent
    case 'progress':
      return Gauge
    case 'url':
      return Globe
    case 'email':
      return Mail
    default:
      return Phone
  }
}
function formatName(format: string): string {
  if (format.startsWith('currency:')) {
    const code = format.slice(9)
    try {
      return (
        new Intl.NumberFormat(region(), { style: 'currency', currency: code })
          .formatToParts(0)
          .find((part) => part.type === 'currency')?.value ?? code
      )
    } catch {
      return code
    }
  }
  switch (format) {
    case 'number':
      return 'Number with separators'
    case 'percent':
      return 'Percent'
    case 'progress':
      return 'Progress'
    case 'url':
      return 'Web address'
    case 'email':
      return 'Email'
    default:
      return 'Phone'
  }
}
const keyOf = (column: string) => (column.startsWith('formula.') ? column.slice(8) : bare(column))
function additions(kit: Kit, columns: readonly string[]): MenuEntry[] {
  const live = kit.live
  const base = live.base
  if (!base) return []
  const kinds = live.view?.orden.rows ?? 'notes'
  const others = knownProperties(base, kinds, live.rows)
    .filter((one) => !columns.includes(one))
    .map((one) => ({
      label: propertyName(one, displayName(base, one)),
      icon: columnIcon(base, one, live.rows),
      run: () => kit.change((b, at) => showColumn(b, at, live.rows, one)),
    }))
  if (kinds !== 'notes') return others
  const shown = live.answer?.groups.flatMap((group) => group.rows) ?? []
  const reverse = reverseOffers(base, shown, live.rows, live.context).map((offer) => ({
    label: `← ${offer.name}`,
    icon: Link,
    run: () =>
      kit.change((b, at) => {
        const name = freeFormulaName(b, offer.name)
        return showColumn(setFormula(b, name, reverseFormula(offer.property)), at, live.rows, `formula.${name}`)
      }),
  }))
  const ids = base.orden.id
    ? []
    : [
        {
          label: 'Unique ID',
          icon: IdCard,
          run: () => {
            const property = 'id'
            const { rows } = live
            const own = rows.filter((row) => inBase(base, row, live.context))
            const notes = idRepairs(own, property, '').map(({ row, id }) => ({
              row,
              change: { note: { [property]: id } },
            }))
            void asOneUndo([
              () =>
                kit.changed((b, at) =>
                  showColumn(setBaseOrden(b, 'id', { property, prefix: '' }), at, rows, `note.${property}`),
                ),
              () => writeEach(notes),
            ])
          },
        },
      ]
  return [
    ...others,
    DIVIDER,
    ...reverse,
    { label: 'Formula', icon: SquareFunction, run: () => (live.builder = { kind: 'formula' }) },
    { label: 'Rollup', icon: Sigma, run: () => (live.builder = { kind: 'rollup' }) },
    { label: 'Button', icon: MousePointerClick, run: () => (live.builder = { kind: 'button' }) },
    ...ids,
  ]
}
export const grouped = (
  event: MouseEvent | undefined,
  label: string,
  icon: IconNode,
  more: () => Promise<MenuEntry[]>,
): MenuEntry => ({
  label,
  icon,
  more,
  run: () => {
    if (event) void more().then((rows) => menu.show(event, rows, { title: label }))
  },
})
export function columnMenu(kit: Kit, column: string, columns: readonly string[], event?: MouseEvent): MenuEntry[] {
  const live = kit.live
  const base = live.base
  if (!base || !kit.writable) return []
  const view = live.view
  const place = columns.indexOf(column)
  const frozen = view?.orden.freeze ?? 0
  const formula = column.startsWith('formula.') ? base.formulas[column.slice(8)] : undefined
  const note = isNoteProperty(column)
  const format = formatOf(base, column)
  return [
    {
      label: 'Ascending',
      icon: ArrowUpNarrowWide,
      run: () => kit.change((b, i) => setSort(b, i, () => [{ property: column, direction: 'ASC' }])),
    },
    {
      label: 'Descending',
      icon: ArrowDownWideNarrow,
      run: () => kit.change((b, i) => setSort(b, i, () => [{ property: column, direction: 'DESC' }])),
    },
    DIVIDER,
    grouped(event, 'Summary', Calculator, () =>
      Promise.resolve([
        {
          label: 'None',
          icon: CircleOff,
          checked: !held(view?.summaries, column),
          run: () => kit.change((b, i) => setSummary(b, i, column, null)),
        },
        ...DEFAULT_SUMMARIES.map((name) => ({
          label: summaryName(name),
          icon: Sigma,
          checked: view?.summaries[column] === name,
          run: () => kit.change((b, i) => setSummary(b, i, column, name)),
        })),
      ]),
    ),
    grouped(event, 'Add a column', Plus, () => Promise.resolve(additions(kit, columns))),
    DIVIDER,
    ...(note
      ? [
          {
            label: 'Options',
            icon: ListChecks,
            checked: optionsAt(base, column).length > 0,
            run: () => {
              if (!optionsAt(base, column).length && base.orden.id?.property !== bare(column)) {
                const options = optionsFor(valuesOf(live.rows, column))
                kit.change((b) => setOptions(b, column, (now) => (now.length ? now : options)))
              }
              live.builder = { kind: 'options', column }
            },
          },
        ]
      : []),
    ...(note || formula !== undefined
      ? [
          grouped(event, 'Format', SlidersHorizontal, () =>
            Promise.resolve([
              {
                label: 'None',
                icon: CircleOff,
                checked: format === undefined,
                run: () => kit.change((b) => setProperty(b, keyOf(column), { format: undefined })),
              },
              ...FORMATS.map((one) => ({
                label: formatName(one),
                icon: formatIcon(one),
                checked: format === one,
                run: () => kit.change((b) => setProperty(b, keyOf(column), { format: one })),
              })),
            ]),
          ),
        ]
      : []),
    ...(formula !== undefined
      ? [
          {
            label: 'Edit',
            icon: Pencil,
            run: () =>
              (live.builder = {
                kind: readRollup(formula) !== null ? 'rollup' : 'formula',
                column,
              }),
          },
        ]
      : []),
    ...(isButton(column)
      ? [{ label: 'Edit', icon: Pencil, run: () => (live.builder = { kind: 'button', column }) }]
      : []),
    ...(view?.type === 'form' && note
      ? [
          {
            label: 'Required',
            icon: Asterisk,
            checked: view.orden.required?.includes(bare(column)) === true,
            run: () =>
              kit.change((b, i) => {
                const was = b.views[i]?.orden.required ?? []
                const key = bare(column)
                const next = was.includes(key) ? was.filter((one) => one !== key) : [...was, key]
                return setViewOrden(b, i, 'required', next.length ? next : undefined)
              }),
          },
        ]
      : []),
    ...(view?.type === 'table' || view?.type === undefined
      ? [
          place < frozen
            ? {
                label: 'Unfreeze',
                icon: CirclePlay,
                run: () => kit.change((b, i) => setViewOrden(b, i, 'freeze', undefined)),
              }
            : {
                label: 'Freeze up to here',
                icon: Snowflake,
                run: () =>
                  kit.change((b, i) =>
                    setViewOrden(b, i, 'freeze', columnsOf(b, i, live.rows).indexOf(column) + 1 || undefined),
                  ),
              },
        ]
      : []),
    DIVIDER,
    { label: 'Rename', icon: Pencil, run: () => (live.builder = { kind: 'name', column }) },
    {
      label: 'Hide',
      icon: EyeOff,
      disabled: columns.length < 2,
      run: () => kit.change((b, i) => hideColumn(b, i, live.rows, column)),
    },
  ]
}
