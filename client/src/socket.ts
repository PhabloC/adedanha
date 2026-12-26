import { io } from 'socket.io-client'

const onVercel = import.meta.env.PROD

export const serverConfigured = true

export const socket = io({
  autoConnect: true,
  path: onVercel ? '/api/socket-io/socket.io' : '/socket.io',
  transports: onVercel ? ['websocket'] : ['polling', 'websocket'],
  addTrailingSlash: false,
})

export const SESSION_KEY = 'adedanha-session'

export type Session = {
  playerId: string
  code: string
}
