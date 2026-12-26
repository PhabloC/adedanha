import { createGameServer } from '../../server/src/game-server.js'
import { normalizeSocketRequest } from '../../server/src/socket-path.js'

const { httpServer } = await createGameServer({
  requireRedis: true,
})

httpServer.prependListener('request', normalizeSocketRequest)
httpServer.prependListener('upgrade', normalizeSocketRequest)

export default httpServer
