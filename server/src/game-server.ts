import { createServer } from 'node:http'
import { createAdapter } from '@socket.io/redis-adapter'
import { Server, type Socket } from 'socket.io'
import type { ScoreValue } from '../../shared/types.js'
import {
  acceptGame,
  advanceRoom,
  confirmScores,
  createRoom,
  disconnectSocket,
  findPlayerBySocket,
  finishMatch,
  joinRoom,
  leaveRoom,
  nextDueAt,
  randomCode,
  rejoinRoom,
  rematch,
  setColumns,
  setScore,
  startGame,
  stopGame,
  toPublic,
  updateAnswer,
  type Room,
} from './rooms.js'
import {
  bindSocket,
  deleteRoom,
  getRedis,
  getRoom,
  roomCodeForSocket,
  saveRoom,
  unbindSocket,
  usesRedis,
  withRoomLock,
} from './store.js'

type GameServerOptions = {
  path?: string
  requireRedis?: boolean
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

function fail(socket: { emit: (event: string, payload: { message: string }) => void }, error: unknown) {
  const message = error instanceof Error ? error.message : 'Não deu para fazer isso agora.'
  socket.emit('room:error', { message })
}

export async function createGameServer(options: GameServerOptions = {}) {
  const httpServer = createServer()
  const io = new Server(httpServer, {
    path: options.path ?? '/socket.io',
    addTrailingSlash: false,
    cors: { origin: true },
    transports: ['polling', 'websocket'],
  })

  try {
    const redis = await getRedis()
    if (redis) {
      const publisher = redis.duplicate()
      const subscriber = redis.duplicate()
      await Promise.all([publisher.connect(), subscriber.connect()])
      io.adapter(createAdapter(publisher, subscriber))
    }
  } catch (error) {
    console.error('Não conectou no Redis', error)
  }

  async function emitRoom(code: string) {
    const room = await getRoom(code)
    if (!room) return
    for (const player of room.players) {
      if (!player.socketId) continue
      io.to(player.socketId).emit('room:state', toPublic(room, player.id))
    }
  }

  function arm(room: Room) {
    const previous = timers.get(room.code)
    if (previous) clearTimeout(previous)
    const due = nextDueAt(room)
    if (!due) {
      timers.delete(room.code)
      return
    }
    const timer = setTimeout(() => {
      void tick(room.code)
    }, Math.max(0, due - Date.now()))
    timers.set(room.code, timer)
  }

  async function tick(code: string) {
    try {
      await withRoomLock(code, async () => {
        const room = await getRoom(code)
        if (!room) return
        const result = advanceRoom(room, Date.now(), () => {})
        if (result === 'delete') {
          await deleteRoom(code)
          timers.delete(code)
          return
        }
        if (result === 'changed') await saveRoom(room)
        arm(room)
      })
      await emitRoom(code)
    } catch (error) {
      console.error(error)
    }
  }

  async function withPlayer(socket: Socket, run: (room: Room) => void | Promise<void>) {
    const code = await roomCodeForSocket(socket.id)
    if (!code) {
      fail(socket, new Error('Você não está em uma sala.'))
      return
    }
    await withRoomLock(code, async () => {
      const room = await getRoom(code)
      if (!room) throw new Error('Sala não encontrada.')
      const advanced = advanceRoom(room, Date.now(), () => {})
      if (advanced === 'delete') {
        await deleteRoom(code)
        throw new Error('Sala não encontrada.')
      }
      await run(room)
      await saveRoom(room)
      arm(room)
    })
    await emitRoom(code)
  }

  io.use((_socket, next) => {
    if (options.requireRedis && !usesRedis()) {
      next(new Error('O jogo ainda não está ligado ao armazenamento das salas.'))
      return
    }
    if (options.requireRedis) {
      void getRedis()
        .then((redis) => {
          if (!redis) next(new Error('O jogo ainda não está ligado ao armazenamento das salas.'))
          else next()
        })
        .catch(() => next(new Error('Não conectou no armazenamento das salas.')))
      return
    }
    next()
  })

  io.on('connection', (socket) => {
    socket.on('room:create', async ({ name }: { name: string }) => {
      try {
        if (!name?.trim()) throw new Error('Digite um nome.')
        let code = randomCode()
        for (let attempt = 0; attempt < 12; attempt += 1) {
          if (!(await getRoom(code))) break
          code = randomCode()
        }
        if (await getRoom(code)) throw new Error('Não deu para criar a sala agora.')
        const { room, player } = createRoom(name, socket.id, code)
        await saveRoom(room)
        await bindSocket(socket.id, room.code)
        await socket.join(room.code)
        socket.emit('room:joined', { playerId: player.id, code: room.code })
        arm(room)
        await emitRoom(room.code)
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('room:join', async ({ code, name }: { code: string; name: string }) => {
      try {
        if (!name?.trim()) throw new Error('Digite um nome.')
        if (!code?.trim()) throw new Error('Digite o código da sala.')
        const roomCode = code.trim().toUpperCase()
        let playerId = ''
        await withRoomLock(roomCode, async () => {
          const room = await getRoom(roomCode)
          if (!room) throw new Error('Sala não encontrada.')
          advanceRoom(room, Date.now(), () => {})
          const joined = joinRoom(room, name, socket.id)
          playerId = joined.player.id
          await saveRoom(room)
          arm(room)
        })
        await bindSocket(socket.id, roomCode)
        await socket.join(roomCode)
        socket.emit('room:joined', { playerId, code: roomCode })
        await emitRoom(roomCode)
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('room:rejoin', async ({ code, playerId }: { code: string; playerId: string }) => {
      try {
        const roomCode = code.trim().toUpperCase()
        await withRoomLock(roomCode, async () => {
          const room = await getRoom(roomCode)
          if (!room) throw new Error('Sala não encontrada.')
          advanceRoom(room, Date.now(), () => {})
          rejoinRoom(room, playerId, socket.id)
          await saveRoom(room)
          arm(room)
        })
        await bindSocket(socket.id, roomCode)
        await socket.join(roomCode)
        socket.emit('room:joined', { playerId, code: roomCode })
        await emitRoom(roomCode)
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('room:sync', async () => {
      const code = await roomCodeForSocket(socket.id)
      if (!code) return
      try {
        let changed = false
        await withRoomLock(code, async () => {
          const room = await getRoom(code)
          if (!room) return
          const result = advanceRoom(room, Date.now(), () => {})
          if (result === 'delete') {
            await deleteRoom(code)
            changed = true
            return
          }
          if (result === 'changed') {
            await saveRoom(room)
            changed = true
          }
          arm(room)
        })
        if (changed) await emitRoom(code)
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('room:columns', async ({ labels, totalRounds }: { labels: string[]; totalRounds: number }) => {
      try {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          setColumns(room, player.id, labels ?? [], Number(totalRounds))
        })
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('game:start', async () => {
      try {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          startGame(room, player.id, () => {})
        })
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('game:accept', async () => {
      try {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          acceptGame(room, player.id, () => {})
        })
      } catch (error) {
        fail(socket, error)
      }
    })

    let answerQueue: Promise<void> = Promise.resolve()
    function queueAnswers(run: () => Promise<void>) {
      answerQueue = answerQueue.then(run).catch((error) => {
        fail(socket, error)
      })
    }

    function applyAnswers(room: Room, playerId: string, answers: Record<string, string> | undefined) {
      if (!answers || typeof answers !== 'object') return
      for (const [columnId, value] of Object.entries(answers)) {
        if (typeof value !== 'string') continue
        if (!room.columns.some((column) => column.id === columnId)) continue
        updateAnswer(room, playerId, columnId, value)
      }
    }

    socket.on('game:answers', (data: { round: number; answers: Record<string, string> }) => {
      queueAnswers(async () => {
        const code = await roomCodeForSocket(socket.id)
        if (!code) return
        await withRoomLock(code, async () => {
          const room = await getRoom(code)
          if (!room) return
          const advanced = advanceRoom(room, Date.now(), () => {})
          if (advanced === 'delete') {
            await deleteRoom(code)
            return
          }
          const player = findPlayerBySocket(room, socket.id)
          if (!player) return
          if (room.phase === 'playing' && room.currentRound === data?.round) {
            applyAnswers(room, player.id, data.answers)
            await saveRoom(room)
          } else if (advanced === 'changed') {
            await saveRoom(room)
          }
        })
      })
    })

    socket.on('game:answer', ({ columnId, value }: { columnId: string; value: string }) => {
      queueAnswers(async () => {
        const code = await roomCodeForSocket(socket.id)
        if (!code) return
        let payload: ReturnType<typeof toPublic> | null = null
        await withRoomLock(code, async () => {
          const room = await getRoom(code)
          if (!room) return
          advanceRoom(room, Date.now(), () => {})
          const player = findPlayerBySocket(room, socket.id)
          if (!player) return
          updateAnswer(room, player.id, columnId, value ?? '')
          await saveRoom(room)
          payload = toPublic(room, player.id)
        })
        if (payload) socket.emit('room:state', payload)
      })
    })

    socket.on('game:stop', (data?: { round: number; answers: Record<string, string> }) => {
      queueAnswers(async () => {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          if (data && data.round !== room.currentRound) throw new Error('A rodada já parou.')
          if (room.phase === 'playing' && data) applyAnswers(room, player.id, data.answers)
          stopGame(room, player.id, () => {})
        })
      })
    })

    socket.on('game:score', async ({ columnId, points }: { columnId: string; points: ScoreValue }) => {
      try {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          setScore(room, player.id, columnId, points)
        })
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('game:confirm', async () => {
      try {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          confirmScores(room, player.id, () => {})
        })
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('game:finish', () => {
      queueAnswers(async () => {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          finishMatch(room, player.id)
        })
      })
    })

    socket.on('game:rematch', async () => {
      try {
        await withPlayer(socket, (room) => {
          const player = findPlayerBySocket(room, socket.id)
          if (!player) throw new Error('Você não está em uma sala.')
          rematch(room, player.id)
        })
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('room:leave', async () => {
      const code = await roomCodeForSocket(socket.id)
      try {
        if (code) {
          await withRoomLock(code, async () => {
            const room = await getRoom(code)
            if (!room) return
            const left = leaveRoom(room, socket.id, () => {})
            if (!left.room) await deleteRoom(code)
            else {
              await saveRoom(left.room)
              arm(left.room)
            }
          })
        }
        await unbindSocket(socket.id)
        socket.emit('room:left')
        if (code) {
          await socket.leave(code)
          await emitRoom(code)
        }
      } catch (error) {
        fail(socket, error)
      }
    })

    socket.on('disconnect', async () => {
      const code = await roomCodeForSocket(socket.id)
      if (!code) return
      try {
        await withRoomLock(code, async () => {
          const room = await getRoom(code)
          if (!room) return
          disconnectSocket(room, socket.id)
          await saveRoom(room)
          arm(room)
        })
        await unbindSocket(socket.id)
        await emitRoom(code)
      } catch (error) {
        console.error(error)
      }
    })
  })

  return { httpServer, io }
}
