import { createGameServer } from '../../server/src/game-server.ts'
import { normalizeSocketRequest } from '../../server/src/socket-path.ts'

const { httpServer } = await createGameServer({
  requireRedis: true,
})

httpServer.prependListener('request', normalizeSocketRequest)
httpServer.prependListener('upgrade', normalizeSocketRequest)

export default httpServer
