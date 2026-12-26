import { createGameServer } from '../server/src/game-server.ts'

const { httpServer } = await createGameServer({
  path: '/api/socket-io',
  requireRedis: true,
})

export default httpServer
