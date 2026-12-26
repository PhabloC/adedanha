import { createGameServer } from './game-server.ts'

const port = Number(process.env.PORT) || 3001
const { httpServer } = await createGameServer()

httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Adedanha em http://localhost:${port}`)
})
