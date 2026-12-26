import cors from 'cors'
import express from 'express'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import type { ScoreValue } from '../../shared/types.ts'
import {
  acceptGame,
  confirmScores,
  createRoom,
  disconnectSocket,
  findPlayerBySocket,
  findRoomBySocket,
  joinRoom,
  leaveRoom,
  rejoinRoom,
  finishMatch,
  rematch,
  setColumns,
  setScore,
  startGame,
  stopGame,
  toPublic,
  updateAnswer,
} from './rooms.ts'

const allowedOrigins = (process.env.CLIENT_ORIGIN ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean)

function isAllowedOrigin(origin: string | undefined) {
  if (!origin) return true
  if (allowedOrigins.length === 0) return true
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true
  return allowedOrigins.includes(origin)
}

const app = express()
app.use(
  cors({
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin))
    },
  }),
)
app.get('/health', (_req, res) => {
  res.json({ ok: true })
})

const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin))
    },
  },
})

function emitRoom(code: string) {
  const sockets = io.sockets.adapter.rooms.get(code)
  if (!sockets) return
  for (const socketId of sockets) {
    const socket = io.sockets.sockets.get(socketId)
    if (!socket) continue
    const room = findRoomBySocket(socketId) ?? undefined
    const current = room
    if (!current || current.code !== code) continue
    const player = findPlayerBySocket(current, socketId)
    if (!player) continue
    socket.emit('room:state', toPublic(current, player.id))
  }
}

function fail(socket: { emit: (event: string, payload: { message: string }) => void }, error: unknown) {
  const message = error instanceof Error ? error.message : 'Não deu para fazer isso agora.'
  socket.emit('room:error', { message })
}

io.on('connection', (socket) => {
  socket.on('room:create', ({ name }: { name: string }) => {
    try {
      if (!name?.trim()) throw new Error('Digite um nome.')
      const { room, player } = createRoom(name, socket.id)
      socket.join(room.code)
      socket.emit('room:joined', { playerId: player.id, code: room.code })
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('room:join', ({ code, name }: { code: string; name: string }) => {
    try {
      if (!name?.trim()) throw new Error('Digite um nome.')
      if (!code?.trim()) throw new Error('Digite o código da sala.')
      const { room, player } = joinRoom(code, name, socket.id)
      socket.join(room.code)
      socket.emit('room:joined', { playerId: player.id, code: room.code })
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('room:rejoin', ({ code, playerId }: { code: string; playerId: string }) => {
    try {
      const { room } = rejoinRoom(code, playerId, socket.id)
      socket.join(room.code)
      socket.emit('room:joined', { playerId, code: room.code })
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('room:columns', ({ labels, totalRounds }: { labels: string[]; totalRounds: number }) => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      setColumns(room, player.id, labels ?? [], Number(totalRounds))
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:start', () => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      startGame(room, player.id, () => emitRoom(room.code))
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:accept', () => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      acceptGame(room, player.id, () => emitRoom(room.code))
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:answer', ({ columnId, value }: { columnId: string; value: string }) => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return
    try {
      updateAnswer(room, player.id, columnId, value ?? '')
      socket.emit('room:state', toPublic(room, player.id))
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:stop', () => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      stopGame(room, player.id, () => emitRoom(room.code))
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:score', ({ columnId, points }: { columnId: string; points: ScoreValue }) => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      setScore(room, player.id, columnId, points)
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:confirm', () => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      confirmScores(room, player.id, () => emitRoom(room.code))
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:finish', () => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      finishMatch(room, player.id)
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('game:rematch', () => {
    const room = findRoomBySocket(socket.id)
    const player = room ? findPlayerBySocket(room, socket.id) : undefined
    if (!room || !player) return fail(socket, new Error('Você não está em uma sala.'))
    try {
      rematch(room, player.id)
      emitRoom(room.code)
    } catch (error) {
      fail(socket, error)
    }
  })

  socket.on('room:leave', () => {
    const current = findRoomBySocket(socket.id)
    const code = current?.code
    const left = leaveRoom(socket.id, () => {
      if (code) emitRoom(code)
    })
    socket.emit('room:left')
    if (left?.code) socket.leave(left.code)
    if (left?.room) emitRoom(left.code)
  })

  socket.on('disconnect', () => {
    const current = findRoomBySocket(socket.id)
    const code = current?.code
    const room = disconnectSocket(socket.id, () => {
      if (code) emitRoom(code)
    })
    if (room) emitRoom(room.code)
  })
})

const port = Number(process.env.PORT) || 3001
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Adedanha em http://localhost:${port}`)
})
