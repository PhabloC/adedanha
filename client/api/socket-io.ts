import { createServer } from 'node:http'

function safeMessage(error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  return message.replace(/rediss?:\/\/\S+/gi, '[redis]')
}

let bootError = ''

try {
  const { createGameServer } = await import('../../server/src/game-server.js')
  const { normalizeSocketRequest } = await import('../../server/src/socket-path.js')
  const { httpServer } = await createGameServer({ requireRedis: true })
  httpServer.prependListener('request', normalizeSocketRequest)
  httpServer.prependListener('upgrade', normalizeSocketRequest)
  var server = httpServer
} catch (error) {
  bootError = safeMessage(error)
  console.error('Falha ao iniciar o jogo', bootError)
  var server = createServer((_req, res) => {
    res.statusCode = 500
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end(bootError || 'Não conectou no servidor.')
  })
}

export default server
