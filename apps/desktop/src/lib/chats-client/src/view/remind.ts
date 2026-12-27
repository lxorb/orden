import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { Message } from '@orden/chats'
import { mount, unmount } from 'svelte'
import { reminders } from './reminders.svelte'

const sheet = onceLoaded(() => import('./ReminderSheet.svelte'))
export async function askReminder(chat: string, message: Message): Promise<void> {
  const { default: ReminderSheet } = await pressLoaded(sheet)
  let shown: ReturnType<typeof mount> | null = null
  const close = () => {
    if (shown) void unmount(shown, { outro: true })
    shown = null
  }
  shown = mount(ReminderSheet, {
    target: document.body,
    props: {
      onpick: (at: number) => {
        close()
        void reminders.add(chat, message, at)
      },
      onclose: close,
    },
  })
}
