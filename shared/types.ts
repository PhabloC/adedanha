export type Phase =
  | 'waiting'
  | 'setup'
  | 'ready'
  | 'accept'
  | 'drawing'
  | 'playing'
  | 'stopped'
  | 'scoring'
  | 'roundResult'
  | 'finished'

export type ScoreValue = 0 | 5 | 10

export type PlayerPublic = {
  id: string
  name: string
  isHost: boolean
  connected: boolean
}

export type Column = {
  id: string
  label: string
}

export type PublicRoom = {
  code: string
  phase: Phase
  you: string
  hostId: string
  players: PlayerPublic[]
  columns: Column[]
  totalRounds: number
  currentRound: number
  letter: string | null
  drawReel: string[]
  answers: Record<string, Record<string, string>>
  scores: Record<string, Record<string, ScoreValue>>
  confirmed: Record<string, boolean>
  totals: Record<string, number>
  roundPoints: Record<string, number>
  stoppedBy: string | null
  usedLetters: string[]
  accepted: Record<string, boolean>
  maxPlayers: number
}

export const MAX_PLAYERS = 8
export const MIN_PLAYERS = 2

export const SUGGESTED_COLUMNS = [
  'Nome',
  'Cidade',
  'Animal',
  'Objeto',
  'Comida',
  'Cor',
  'Profissão',
  'Fruta',
  'País',
  'Filme',
]

export const LETTERS = 'ABCDEFGHIJLMNOPQRSTUVXZ'.split('')
