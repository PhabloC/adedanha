import { createGameServer } from '../server/src/game-server.ts'

const { httpServer } = await createGameServer({
  path: '/api/socket-io/socket.io',
  requireRedis: true,
})

export default httpServer
