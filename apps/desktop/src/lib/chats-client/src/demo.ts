import type { Who } from '@orden/chats'
import type { ChatsDemo, ChatsDemoPerson } from '@orden/contracts'
import { chatSpaces } from '../../gates/src/api'
import { MemoryServer } from './memory-server'
import { openChat } from './view/open'
import { useStore } from './view/source.svelte'
import { fileNameOf } from '@orden/chats/file-name'

const whoOf = (id: string): Who => `user:${id}`
export async function demoChats(me: ChatsDemoPerson): Promise<ChatsDemo> {
  const server = new MemoryServer(whoOf(me.id))
  chatSpaces.everywhere = true
  useStore(await server.store())
  return {
    add: (folder, name, members) => {
      const path = `${folder}/${name}.chat`
      const seated = members.map((one) => ({ who: whoOf(one.id), name: one.name, role: 'write' as const }))
      server.add(path, [{ who: whoOf(me.id), name: me.name, role: 'owner' }, ...seated])
      return path
    },
    say: (path, from, body) => {
      const chat = server.at(path)
      return chat && server.speak(chat, whoOf(from), body)
    },
    picture: (path, from, url, { width, height, name, caption }) => {
      const chat = server.at(path)
      if (!chat) return null
      const type = /\.(jpe?g)$/i.test(url) ? 'image/jpeg' : /\.webp$/i.test(url) ? 'image/webp' : 'image/png'
      const file = { hash: server.filed(url), name: fileNameOf(name ?? url), size: 0, type, width, height }
      return server.speak(chat, whoOf(from), caption ?? '', { files: [file] })
    },
    react: (path, message, who, emoji) => {
      const chat = server.at(path)
      if (chat) server.place(chat, whoOf(who), { kind: 'react', id: server.id(), target: message, emoji, on: true })
    },
    typing: (path, who) => {
      const chat = server.at(path)
      if (chat) server.typing(chat, whoOf(who))
    },
    open: (path, how) => {
      openChat(path, how)
    },
  }
}
