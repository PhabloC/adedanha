import type { IncomingMessage } from 'node:http'

export function normalizeSocketRequest(req: IncomingMessage) {
  const raw = req.url ?? '/'
  if (raw.startsWith('/socket.io')) return
  const queryAt = raw.indexOf('?')
  const search = queryAt === -1 ? '' : raw.slice(queryAt)
  req.url = `/socket.io${search}`
}
