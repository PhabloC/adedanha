import { io } from 'socket.io-client'

export const socket = io({
  autoConnect: true,
})

export const SESSION_KEY = 'adedanha-session'

export type Session = {
  playerId: string
  code: string
}
