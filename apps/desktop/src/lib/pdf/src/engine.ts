export function decodesImages(agent: string = navigator.userAgent): boolean {
  const webkit = agent.includes('AppleWebKit/') && !/(Chrome|Chromium|CriOS|Edg)\//.test(agent)
  return !webkit
}
