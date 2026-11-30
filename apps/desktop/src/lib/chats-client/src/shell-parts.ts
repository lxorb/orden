import { registerSettingFields } from '@orden/contracts'

registerSettingFields({
  section: 'general',
  group: 'Chats',
  load: () => import('./setting-fields').then((one) => one.chatsFields),
})
