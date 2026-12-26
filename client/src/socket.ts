import { io } from 'socket.io-client'

const configuredUrl = import.meta.env.VITE_SERVER_URL?.trim().replace(/\/$/, '') ?? ''

export const serverConfigured = configuredUrl.length > 0 || !import.meta.env.PROD

export const socket = configuredUrl
  ? io(configuredUrl, { autoConnect: serverConfigured })
  : io({ autoConnect: serverConfigured })

export const SESSION_KEY = 'adedanha-session'

export type Session = {
  playerId: string
  code: string
}
