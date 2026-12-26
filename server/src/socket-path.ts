import type { IncomingMessage } from 'node:http'

const PUBLIC_PREFIXES = ['/api/socket-io/socket.io', '/api/socket-io']

export function normalizeSocketRequest(req: IncomingMessage) {
  const raw = req.url ?? '/'
  const queryAt = raw.indexOf('?')
  const pathname = queryAt === -1 ? raw : raw.slice(0, queryAt)
  const search = queryAt === -1 ? '' : raw.slice(queryAt)

  for (const prefix of PUBLIC_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      req.url = `/socket.io${pathname.slice(prefix.length)}${search}`
      return
    }
  }
}
