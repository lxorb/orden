function answered(socket: WebSocket): boolean {
  try {
    socket.close(1000)
  } catch {
    return false
  }
  return true
}
export async function closedBack(socket: WebSocket, gone: () => Promise<void>): Promise<void> {
  try {
    await gone()
  } finally {
    answered(socket)
  }
}
