import { settingFieldsIn } from '@orden/contracts'
import { method, isDesktop, isMobile, platform } from '../../platform/src/api'
import { setWeekStart } from '../../look-sync/src/api'
import { WEEK_CHOICES, weekChosen } from '../../week/src/api'
import { chatsOn } from '../../gates/src/api'
import { usageChoice } from '../../usage/src/api'
import { type Confirming, DEFAULTS, modes, REMIND_BEFORE } from '../../modes/src/api'
import { recovery } from '../../history/src/api'
import { DEFAULT_DAYS, DEFAULT_MINUTES, KEEP_DAYS, SNAPSHOT_MINUTES } from '../../snapshots/src/api'
import { hasTray, residency } from '../../quitting/src/api'
import { tabCycle } from '../../tab-cycle/src/api'
import { fitTabs, iconTabs, unloadTabs } from '../../tab-strip/src/api'
import { swipeChoice } from '../../back-swipe/src/api'
import { asChannel, switchWebChannel, updates, webChannel } from '../../updates/src/api'
import type { Field, Group, Pane } from './fields'
import { kept, labelled, mode } from './held'
import { gpu } from './gpu.svelte'
import { versionField } from './version.svelte'
import { keptForGood } from '../../kept-for-good/src/api'
import { formerGroups } from './former-group'
import { leftBehind } from './former-left.svelte'

function leftGroups(): Group[] {
  void leftBehind.ask()
  return formerGroups(leftBehind.left, leftBehind.said)
}

function gpuGroup(): Group {
  void gpu.ask()
  return {
    title: 'Hardware acceleration',
    ...(gpu.line ? { caption: gpu.line } : {}),
    fields: [
      {
        kind: 'switch',
        key: 'general.hardwareAcceleration',
        label: 'Hardware acceleration',
        hint: 'Draws the app on the graphics card; turn it off if the window flickers or stays blank.',
        words: ['gpu', 'graphics', 'software', 'rendering', 'cpu', 'restart'],
        initial: true,
        get: () => gpu.on,
        set: (on) => void gpu.set(on),
      },
    ],
  }
}
function privacyGroup(): Group {
  return {
    title: 'Privacy',
    fields: [
      ...settingFieldsIn('general', 'Privacy'),
      {
        kind: 'switch',
        key: 'general.usageData',
        label: 'Share anonymous usage data',
        hint: 'Sends a daily count under a random ID per install, to see who keeps using Orden; never notes or typing.',
        words: ['analytics', 'telemetry', 'usage', 'statistics', 'improve', 'privacy'],
        initial: true,
        get: () => usageChoice.helping,
        set: (on) => usageChoice.setHelping(on),
      },
    ],
  }
}
const CONFIRMED: [Confirming, string][] = [
  ['confirmMove', 'Ask before moving'],
  ['confirmCopy', 'Ask before copying'],
  ['confirmDelete', 'Ask before deleting'],
  ['confirmArchive', 'Ask before archiving'],
  ['confirmRestore', 'Ask before restoring'],
]
function confirmFields(): Field[] {
  return CONFIRMED.map(([kind, label]) => ({
    kind: 'switch',
    key: `general.${kind}`,
    label,
    words: ['confirm', 'confirmation', 'ask', 'several', 'many', 'multiple', 'files', 'modal'],
    ...mode(kind),
  }))
}
function reminderFields(): Field[] {
  const exact = method('exactAlarms')
  const ask = method('askExactAlarms')
  return [
    {
      kind: 'select',
      key: 'general.remindBefore',
      label: 'Reminders',
      hint: 'How long before a task’s time it reminds you, unless the task says otherwise.',
      words: ['reminder', 'notification', 'alarm', 'due', 'time', 'before'],
      options: REMIND_BEFORE.map((minutes) => ({
        value: String(minutes),
        label: minutes < 0 ? 'Off' : minutes === 0 ? 'At the time' : `${minutes} min`,
      })),
      initial: String(DEFAULTS.remindBefore),
      get: () => String(modes.remindBefore),
      set: (value) => modes.set('remindBefore', Number(value)),
    },
    ...(hasTray
      ? ([
          {
            kind: 'switch',
            key: 'general.stayInTray',
            label: 'Stay in the tray',
            hint: 'Keeps Orden running in the tray after its window closes, so chat notices still arrive.',
            words: ['tray', 'background', 'menu bar', 'close', 'quit'],
            ...kept(residency),
          },
        ] satisfies Field[])
      : []),
    ...(exact && ask
      ? ([
          {
            kind: 'switch',
            label: 'Exact alarms',
            hint: 'Lets reminders ring at the exact minute rather than when the phone gets round to it.',
            words: ['alarm', 'reminder', 'exact', 'battery'],
            get: () => exact(),
            set: () => ask(),
          },
        ] satisfies Field[])
      : []),
  ]
}
function keptGroup(): Group {
  keptForGood.look()
  return {
    title: 'Storage',
    fields: [
      {
        kind: 'value',
        label: 'Persistent storage',
        hint: 'Whether this browser keeps what Orden holds here, unsent changes too, when it runs short of space. Press to ask it again.',
        words: ['storage', 'offline', 'persist', 'evict', 'quota', 'browser', 'kept'],
        get: () => (keptForGood.held === null ? '…' : keptForGood.held ? 'Allowed' : 'Blocked'),
        does: 'Try again',
        press: () => void keptForGood.again(),
      },
    ],
  }
}
const channelField = (label: string, hint: string, get: () => string, set: (value: string) => void): Field => ({
  kind: 'segmented',
  label,
  words: ['beta', 'updates', 'nightly', 'channel', 'edge'],
  hint,
  options: labelled({ stable: 'Stable', unstable: 'Unstable' }),
  initial: 'stable',
  get,
  set,
})
export function generalPane(): Pane {
  return {
    id: 'general',
    label: 'General',
    groups: [
      {
        title: 'Version history',
        fields: [
          {
            kind: 'select',
            key: 'general.keepVersionEvery',
            label: 'Keep a version every',
            words: ['backup', 'history', 'snapshot'],
            options: SNAPSHOT_MINUTES.map((minutes) => ({
              value: String(minutes),
              label: minutes ? `${minutes} min` : 'Off',
            })),
            initial: String(DEFAULT_MINUTES),
            get: () => String(recovery.every),
            set: (value) => recovery.setEvery(Number(value)),
          },
          {
            kind: 'select',
            key: 'general.keepVersionsFor',
            label: 'Keep versions for',
            options: KEEP_DAYS.map((days) => ({
              value: String(days),
              label: days === 1 ? '1 day' : `${days} days`,
            })),
            initial: String(DEFAULT_DAYS),
            get: () => String(recovery.days),
            set: (value) => recovery.setDays(Number(value)),
          },
        ],
      },
      ...(keptForGood.able ? [keptGroup()] : []),
      {
        title: 'Tabs',
        fields: [
          {
            kind: 'switch',
            key: 'general.ctrlTabByUse',
            label: 'Ctrl+Tab in order of use',
            hint: 'Ctrl+Tab goes to the tab used last, as in VS Code; off goes through the tabs in the order they sit.',
            words: ['tabs', 'recent', 'switcher'],
            initial: false,
            get: () => tabCycle.byUse,
            set: (on) => tabCycle.setByUse(on),
          },
          {
            kind: 'switch',
            key: 'general.unloadTabs',
            label: 'Unload tabs from their menu',
            hint: 'A tab’s menu offers Unload tab, which lets go of its page and memory until it is chosen again.',
            words: ['unload', 'discard', 'sleep', 'memory', 'ram', 'free', 'tabs'],
            initial: false,
            ...kept(unloadTabs),
          },
          ...(isMobile
            ? []
            : ([
                {
                  kind: 'switch',
                  key: 'general.iconTabs',
                  label: 'Show other tabs as icons',
                  words: ['icon', 'compact', 'pinned', 'title', 'tabs'],
                  initial: true,
                  ...kept(iconTabs),
                },
                {
                  kind: 'switch',
                  key: 'general.fitTabs',
                  label: 'Tabs as wide as their names',
                  words: ['width', 'wide', 'narrow', 'compact', 'fit', 'title', 'tabs'],
                  initial: false,
                  ...kept(fitTabs),
                },
                {
                  kind: 'switch',
                  key: 'general.swipeBetweenPages',
                  label: 'Swipe between pages',
                  words: ['swipe', 'gesture', 'touchpad', 'trackpad', 'back', 'forward', 'history'],
                  initial: true,
                  ...kept(swipeChoice),
                },
              ] satisfies Field[])),
          ...settingFieldsIn('general', 'Tabs'),
        ],
      },
      { title: 'Several files at once', fields: confirmFields() },
      {
        title: 'Tasks',
        fields: [...settingFieldsIn('general', 'Add task'), ...reminderFields()],
      },
      {
        title: 'Calendar',
        fields: [
          {
            kind: 'select',
            key: 'general.weekStart',
            label: 'First day of the week',
            words: ['week', 'start', 'monday', 'sunday', 'saturday', 'date'],
            options: WEEK_CHOICES.map((one) => ({ value: String(one.start), label: one.label })),
            initial: 'null',
            get: () => String(weekChosen()),
            set: (value) => setWeekStart(WEEK_CHOICES.find((one) => String(one.start) === value)?.start ?? null),
          },
        ],
      },
      ...(chatsOn() && !isMobile ? [{ title: 'Chats', fields: settingFieldsIn('general', 'Chats') }] : []),
      ...(isDesktop && ['linux', 'windows'].includes(platform()) ? [gpuGroup()] : []),
      ...(isDesktop ? [privacyGroup()] : []),
      ...(isDesktop ? leftGroups() : []),
      {
        title: 'Updates',
        fields: [
          ...(isDesktop
            ? [
                channelField(
                  'Release channel',
                  'Stable follows released versions; Unstable follows edge builds and can break.',
                  () => updates.channel,
                  (value) => updates.setChannel(asChannel(value)),
                ),
              ]
            : []),
          ...(webChannel
            ? [
                channelField(
                  'Web version',
                  'Stable is the released web app; Unstable is the newest build and can break.',
                  () => webChannel ?? 'stable',
                  (value) => void switchWebChannel(asChannel(value)),
                ),
              ]
            : []),
          versionField(),
          ...settingFieldsIn('general', 'Updates'),
        ],
      },
    ],
  }
}
