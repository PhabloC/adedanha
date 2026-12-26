import { randomUUID } from 'node:crypto'
import { createClient, type RedisClientType } from 'redis'
import type { Room } from './rooms.ts'

const ROOM_PREFIX = 'adedanha:room:'
const SOCKET_PREFIX = 'adedanha:socket:'
const LOCK_PREFIX = 'adedanha:lock:'

const memoryRooms = new Map<string, Room>()
const memorySockets = new Map<string, string>()
const memoryLocks = new Map<string, Promise<void>>()

let redisClient: RedisClientType | null = null
let redisReady: Promise<RedisClientType | null> | null = null

function tcpRedisUrl(value: string | undefined) {
  if (!value) return ''
  return /^(redis|rediss):\/\//.test(value) ? value : ''
}

export function redisUrl() {
  return tcpRedisUrl(process.env.REDIS_URL) || tcpRedisUrl(process.env.KV_URL) || tcpRedisUrl(process.env.UPSTASH_REDIS_URL)
}

export function usesRedis() {
  return redisUrl().length > 0
}

async function redis() {
  if (!usesRedis()) return null
  if (!redisReady) {
    redisReady = (async () => {
      const client = createClient({ url: redisUrl() })
      client.on('error', (error) => {
        console.error('Redis', error)
      })
      await client.connect()
      redisClient = client as RedisClientType
      return redisClient
    })()
  }
  return redisReady
}

export async function getRedis() {
  return redis()
}

function cloneRoom(room: Room): Room {
  return structuredClone(room)
}

export async function getRoom(code: string) {
  const key = code.toUpperCase()
  const client = await redis()
  if (!client) {
    const room = memoryRooms.get(key)
    return room ? cloneRoom(room) : undefined
  }
  const raw = await client.get(ROOM_PREFIX + key)
  return raw ? (JSON.parse(raw) as Room) : undefined
}

export async function saveRoom(room: Room) {
  const client = await redis()
  if (!client) {
    memoryRooms.set(room.code, cloneRoom(room))
    return
  }
  await client.set(ROOM_PREFIX + room.code, JSON.stringify(room), { EX: 60 * 60 * 6 })
}

export async function deleteRoom(code: string) {
  const client = await redis()
  if (!client) {
    memoryRooms.delete(code)
    return
  }
  await client.del(ROOM_PREFIX + code)
}

export async function bindSocket(socketId: string, code: string) {
  const client = await redis()
  if (!client) {
    memorySockets.set(socketId, code)
    return
  }
  await client.set(SOCKET_PREFIX + socketId, code, { EX: 60 * 60 * 6 })
}

export async function unbindSocket(socketId: string) {
  const client = await redis()
  if (!client) {
    memorySockets.delete(socketId)
    return
  }
  await client.del(SOCKET_PREFIX + socketId)
}

export async function roomCodeForSocket(socketId: string) {
  const client = await redis()
  if (!client) return memorySockets.get(socketId)
  return (await client.get(SOCKET_PREFIX + socketId)) ?? undefined
}

export async function withRoomLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
  const client = await redis()
  if (!client) {
    const previous = memoryLocks.get(code) ?? Promise.resolve()
    let release = () => {}
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    memoryLocks.set(
      code,
      previous.then(() => current),
    )
    await previous
    try {
      return await fn()
    } finally {
      release()
    }
  }

  const token = randomUUID()
  const lockKey = LOCK_PREFIX + code
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const locked = await client.set(lockKey, token, { NX: true, PX: 4000 })
    if (locked) {
      try {
        return await fn()
      } finally {
        const current = await client.get(lockKey)
        if (current === token) await client.del(lockKey)
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  throw new Error('A sala está ocupada agora. Tente de novo.')
}
