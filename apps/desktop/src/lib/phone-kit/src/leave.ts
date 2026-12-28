import { account } from '../../accounts/src/api'
import { prompt } from '../../ui-kit/src/api'

export async function leaveAsked(then?: () => void): Promise<void> {
  const sure = await prompt.confirm('app', {
    title: 'Log out?',
    detail: account.user?.email ? `You will be logged out of ${account.user.email} on this phone.` : '',
    confirmLabel: 'Log out',
    danger: true,
  })
  if (!sure) return
  then?.()
  await account.leave()
}
