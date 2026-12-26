import { randomUUID } from 'node:crypto'
import {
  LETTERS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type Column,
  type Phase,
  type PublicRoom,
  type ScoreValue,
} from '../../shared/types.ts'

type Player = {
  id: string
  name: string
  socketId: string | null
  isHost: boolean
  connected: boolean
}

type Room = {
  code: string
  phase: Phase
  players: Player[]
  columns: Column[]
  totalRounds: number
  currentRound: number
  letter: string | null
  drawReel: string[]
  usedLetters: string[]
  answers: Record<string, Record<string, string>>
  scores: Record<string, Record<string, ScoreValue>>
  confirmed: Record<string, boolean>
  accepted: Record<string, boolean>
  totals: Record<string, number>
  roundPoints: Record<string, number>
  stoppedBy: string | null
  timers: ReturnType<typeof setTimeout>[]
}

const rooms = new Map<string, Room>()
const LOBBY_PHASES: Phase[] = ['waiting', 'setup', 'ready']

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  let code = ''
  do {
    code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
  } while (rooms.has(code))
  return code
}

function emptyAnswers(columns: Column[]) {
  return Object.fromEntries(columns.map((column) => [column.id, '']))
}

function pickLetter(used: string[]) {
  const pool = LETTERS.filter((letter) => !used.includes(letter))
  const source = pool.length > 0 ? pool : LETTERS
  return source[Math.floor(Math.random() * source.length)]
}

function makeReel(finalLetter: string) {
  const reel = Array.from({ length: 18 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)])
  reel.push(finalLetter)
  return reel
}

function clearTimers(room: Room) {
  for (const timer of room.timers) clearTimeout(timer)
  room.timers = []
}

function schedule(room: Room, ms: number, fn: () => void) {
  const timer = setTimeout(fn, ms)
  room.timers.push(timer)
}

function hostOf(room: Room) {
  return room.players.find((player) => player.isHost) ?? room.players[0]
}

function connectedPlayers(room: Room) {
  return room.players.filter((player) => player.connected)
}

function lobbyPhase(room: Room): Phase {
  if (connectedPlayers(room).length < MIN_PLAYERS && room.players.length < MIN_PLAYERS) return 'waiting'
  if (room.players.length < MIN_PLAYERS) return 'waiting'
  if (room.columns.length < 2) return 'setup'
  return 'ready'
}

function resetRoundFields(room: Room) {
  room.letter = null
  room.drawReel = []
  room.stoppedBy = null
  room.answers = Object.fromEntries(room.players.map((player) => [player.id, emptyAnswers(room.columns)]))
  room.scores = Object.fromEntries(room.players.map((player) => [player.id, {}]))
  room.confirmed = Object.fromEntries(room.players.map((player) => [player.id, false]))
  room.roundPoints = Object.fromEntries(room.players.map((player) => [player.id, 0]))
}

function guestsOf(room: Room) {
  return room.players.filter((player) => !player.isHost)
}

function transferHost(room: Room) {
  const currentHost = room.players.find((player) => player.isHost)
  if (currentHost?.connected) return
  const nextHost = connectedPlayers(room)[0] ?? room.players[0]
  if (!nextHost) return
  for (const player of room.players) player.isHost = player.id === nextHost.id
}

function autoScorePlayer(room: Room, playerId: string) {
  const answers = room.answers[playerId] ?? emptyAnswers(room.columns)
  room.answers[playerId] = answers
  room.scores[playerId] = room.scores[playerId] ?? {}
  for (const column of room.columns) {
    if (room.scores[playerId][column.id] !== undefined) continue
    room.scores[playerId][column.id] = 0
  }
  room.confirmed[playerId] = true
  room.roundPoints[playerId] = room.columns.reduce((sum, column) => sum + (room.scores[playerId][column.id] ?? 0), 0)
}

function finishRound(room: Room, onChange: () => void) {
  for (const player of room.players) {
    if (!room.confirmed[player.id]) autoScorePlayer(room, player.id)
    room.totals[player.id] = (room.totals[player.id] ?? 0) + (room.roundPoints[player.id] ?? 0)
  }
  room.phase = 'roundResult'
  onChange()
  schedule(room, 4500, () => {
    if (room.phase !== 'roundResult') return
    if (room.currentRound >= room.totalRounds) {
      room.phase = 'finished'
      onChange()
      return
    }
    beginDraw(room, onChange)
  })
}

function connectedGuestsAccepted(room: Room) {
  const guests = guestsOf(room).filter((guest) => guest.connected)
  if (guests.length === 0) return connectedPlayers(room).length > 0
  return guests.every((guest) => room.accepted[guest.id])
}

function connectedPlayersConfirmed(room: Room) {
  const online = connectedPlayers(room)
  return online.length > 0 && online.every((player) => room.confirmed[player.id])
}

export function getRoom(code: string) {
  return rooms.get(code.toUpperCase())
}

export function findRoomBySocket(socketId: string) {
  for (const room of rooms.values()) {
    if (room.players.some((player) => player.socketId === socketId)) return room
  }
  return undefined
}

export function findPlayerBySocket(room: Room, socketId: string) {
  return room.players.find((player) => player.socketId === socketId)
}

export function createRoom(name: string, socketId: string) {
  const host: Player = {
    id: randomUUID(),
    name: name.trim().slice(0, 18),
    socketId,
    isHost: true,
    connected: true,
  }
  const room: Room = {
    code: makeCode(),
    phase: 'waiting',
    players: [host],
    columns: [],
    totalRounds: 5,
    currentRound: 0,
    letter: null,
    drawReel: [],
    usedLetters: [],
    answers: {},
    scores: {},
    confirmed: {},
    accepted: {},
    totals: { [host.id]: 0 },
    roundPoints: {},
    stoppedBy: null,
    timers: [],
  }
  rooms.set(room.code, room)
  return { room, player: host }
}

export function joinRoom(code: string, name: string, socketId: string) {
  const room = getRoom(code)
  if (!room) throw new Error('Sala não encontrada.')
  if (room.players.length >= MAX_PLAYERS) throw new Error(`Essa sala já está com ${MAX_PLAYERS} jogadores.`)
  if (!LOBBY_PHASES.includes(room.phase)) throw new Error('Essa partida já começou.')

  const player: Player = {
    id: randomUUID(),
    name: name.trim().slice(0, 18),
    socketId,
    isHost: false,
    connected: true,
  }
  room.players.push(player)
  room.totals[player.id] = 0
  room.phase = lobbyPhase(room)
  return { room, player }
}

export function rejoinRoom(code: string, playerId: string, socketId: string) {
  const room = getRoom(code)
  if (!room) throw new Error('Sala não encontrada.')
  const player = room.players.find((item) => item.id === playerId)
  if (!player) throw new Error('Jogador não encontrado nessa sala.')
  player.socketId = socketId
  player.connected = true
  if (!room.players.some((item) => item.isHost && item.connected)) transferHost(room)
  return { room, player }
}

function removePlayer(room: Room, playerId: string) {
  room.players = room.players.filter((player) => player.id !== playerId)
  delete room.answers[playerId]
  delete room.scores[playerId]
  delete room.confirmed[playerId]
  delete room.accepted[playerId]
  delete room.totals[playerId]
  delete room.roundPoints[playerId]
}

function scheduleCleanup(room: Room) {
  const anyoneOnline = room.players.some((item) => item.connected)
  if (anyoneOnline) return
  schedule(room, 60_000, () => {
    const current = rooms.get(room.code)
    if (current && current.players.every((item) => !item.connected)) {
      clearTimers(current)
      rooms.delete(current.code)
    }
  })
}

export function settleRoom(room: Room, onChange: () => void) {
  transferHost(room)
  if (LOBBY_PHASES.includes(room.phase)) {
    room.phase = lobbyPhase(room)
    return
  }
  if (room.phase === 'accept' && connectedGuestsAccepted(room)) {
    beginDraw(room, onChange)
    return
  }
  if (room.phase === 'scoring' && connectedPlayersConfirmed(room)) {
    finishRound(room, onChange)
  }
}

export function disconnectSocket(socketId: string, onChange: () => void) {
  const room = findRoomBySocket(socketId)
  if (!room) return null
  const player = findPlayerBySocket(room, socketId)
  if (!player) return room
  player.connected = false
  player.socketId = null
  settleRoom(room, onChange)
  scheduleCleanup(room)
  return room
}

export function leaveRoom(socketId: string, onChange: () => void) {
  const room = findRoomBySocket(socketId)
  if (!room) return null
  const player = findPlayerBySocket(room, socketId)
  if (!player) return { room, code: room.code }
  removePlayer(room, player.id)
  if (room.players.length === 0) {
    clearTimers(room)
    rooms.delete(room.code)
    return { room: null, code: room.code }
  }
  settleRoom(room, onChange)
  scheduleCleanup(room)
  return { room, code: room.code }
}

export function setColumns(room: Room, playerId: string, labels: string[], totalRounds: number) {
  const player = room.players.find((item) => item.id === playerId)
  if (!player?.isHost) throw new Error('Só quem criou a sala define as colunas.')
  if (!LOBBY_PHASES.includes(room.phase)) throw new Error('As colunas já foram fechadas.')

  const clean = labels
    .map((label) => label.trim())
    .filter(Boolean)
    .slice(0, 12)
    .map((label) => label.slice(0, 24))

  if (clean.length < 2) throw new Error('Escolha pelo menos 2 colunas.')

  const rounds = [3, 5, 7, 10].includes(totalRounds) ? totalRounds : 5
  room.columns = clean.map((label) => ({ id: randomUUID(), label }))
  room.totalRounds = rounds
  room.phase = lobbyPhase(room)
}

export function startGame(room: Room, playerId: string, onChange: () => void) {
  const player = room.players.find((item) => item.id === playerId)
  if (!player?.isHost) throw new Error('Só quem criou a sala pode iniciar.')
  if (connectedPlayers(room).length < MIN_PLAYERS) throw new Error('Espere pelo menos mais uma pessoa conectada.')
  if (room.columns.length < 2) throw new Error('Defina as colunas antes de iniciar.')
  if (room.phase !== 'ready') throw new Error('A partida ainda não pode começar.')

  room.accepted = Object.fromEntries(room.players.map((item) => [item.id, item.isHost || !item.connected]))
  room.phase = 'accept'
  if (connectedGuestsAccepted(room)) {
    beginDraw(room, onChange)
    return
  }
  onChange()
}

export function acceptGame(room: Room, playerId: string, onChange: () => void) {
  const player = room.players.find((item) => item.id === playerId)
  if (!player) throw new Error('Você não está nessa sala.')
  if (player.isHost) throw new Error('Quem criou a sala já iniciou a jogada.')
  if (room.phase !== 'accept') throw new Error('Não há jogada para aceitar.')

  room.accepted[playerId] = true
  if (!connectedGuestsAccepted(room)) {
    onChange()
    return
  }
  beginDraw(room, onChange)
}

function beginDraw(room: Room, onChange: () => void) {
  clearTimers(room)
  resetRoundFields(room)
  room.currentRound += 1
  room.letter = pickLetter(room.usedLetters)
  room.usedLetters.push(room.letter)
  room.drawReel = makeReel(room.letter)
  room.phase = 'drawing'
  onChange()
  schedule(room, 2800, () => {
    if (room.phase !== 'drawing') return
    room.phase = 'playing'
    onChange()
  })
}

export function updateAnswer(room: Room, playerId: string, columnId: string, value: string) {
  if (room.phase !== 'playing') throw new Error('Agora não dá para escrever.')
  if (!room.columns.some((column) => column.id === columnId)) throw new Error('Coluna inválida.')
  if (!room.answers[playerId]) room.answers[playerId] = emptyAnswers(room.columns)
  room.answers[playerId][columnId] = value.slice(0, 40)
}

export function stopGame(room: Room, playerId: string, onChange: () => void) {
  if (room.phase !== 'playing') throw new Error('A rodada já parou.')
  room.phase = 'stopped'
  room.stoppedBy = playerId
  onChange()
  schedule(room, 1800, () => {
    if (room.phase !== 'stopped') return
    for (const player of room.players) {
      const answers = room.answers[player.id] ?? emptyAnswers(room.columns)
      room.answers[player.id] = answers
      room.scores[player.id] = {}
      for (const column of room.columns) {
        if (!answers[column.id]?.trim()) room.scores[player.id][column.id] = 0
      }
      if (!player.connected) autoScorePlayer(room, player.id)
    }
    room.phase = 'scoring'
    onChange()
    if (connectedPlayersConfirmed(room)) finishRound(room, onChange)
  })
}

export function setScore(room: Room, playerId: string, columnId: string, points: ScoreValue) {
  if (room.phase !== 'scoring') throw new Error('Agora não é hora de pontuar.')
  if (room.confirmed[playerId]) throw new Error('Você já confirmou a pontuação.')
  if (!room.columns.some((column) => column.id === columnId)) throw new Error('Coluna inválida.')
  const answer = room.answers[playerId]?.[columnId]?.trim() ?? ''
  if (!answer) {
    room.scores[playerId][columnId] = 0
    return
  }
  if (points !== 5 && points !== 10) throw new Error('A pontuação precisa ser 5 ou 10.')
  room.scores[playerId][columnId] = points
}

export function confirmScores(room: Room, playerId: string, onChange: () => void) {
  if (room.phase !== 'scoring') throw new Error('Agora não é hora de confirmar.')
  const scores = room.scores[playerId] ?? {}
  const missing = room.columns.some((column) => scores[column.id] === undefined)
  if (missing) throw new Error('Marque 10 ou 5 em todas as colunas preenchidas.')
  room.confirmed[playerId] = true
  room.roundPoints[playerId] = room.columns.reduce((sum, column) => sum + (scores[column.id] ?? 0), 0)

  if (!connectedPlayersConfirmed(room)) return
  finishRound(room, onChange)
}

const FINISHABLE: Phase[] = ['accept', 'drawing', 'playing', 'stopped', 'scoring', 'roundResult']

export function finishMatch(room: Room, playerId: string) {
  const player = room.players.find((item) => item.id === playerId)
  if (!player?.isHost) throw new Error('Só o anfitrião pode finalizar a partida.')
  if (!FINISHABLE.includes(room.phase)) throw new Error('A partida ainda não pode ser finalizada.')

  if (room.phase === 'scoring') {
    for (const item of room.players) {
      if (room.confirmed[item.id]) continue
      const scores = room.scores[item.id] ?? {}
      room.roundPoints[item.id] = room.columns.reduce((sum, column) => sum + (scores[column.id] ?? 0), 0)
      room.confirmed[item.id] = true
    }
    for (const item of room.players) {
      room.totals[item.id] = (room.totals[item.id] ?? 0) + (room.roundPoints[item.id] ?? 0)
    }
  }

  clearTimers(room)
  room.phase = 'finished'
}

export function rematch(room: Room, playerId: string) {
  const player = room.players.find((item) => item.id === playerId)
  if (!player?.isHost) throw new Error('Só o anfitrião começa uma nova partida.')
  if (room.phase !== 'finished') throw new Error('A partida ainda não terminou.')

  room.players = room.players.filter((item) => item.connected)
  if (room.players.length === 0) throw new Error('Não há jogadores conectados.')
  transferHost(room)
  room.currentRound = 0
  room.letter = null
  room.drawReel = []
  room.usedLetters = []
  room.stoppedBy = null
  room.answers = {}
  room.scores = {}
  room.confirmed = {}
  room.accepted = {}
  room.roundPoints = {}
  room.totals = Object.fromEntries(room.players.map((item) => [item.id, 0]))
  room.phase = lobbyPhase(room)
}

export function toPublic(room: Room, playerId: string): PublicRoom {
  const revealAnswers = ['scoring', 'roundResult', 'finished'].includes(room.phase)
  const answers: PublicRoom['answers'] = {}

  for (const player of room.players) {
    if (player.id === playerId || revealAnswers) {
      answers[player.id] = room.answers[player.id] ?? {}
    } else {
      answers[player.id] = {}
    }
  }

  return {
    code: room.code,
    phase: room.phase,
    you: playerId,
    hostId: hostOf(room)?.id ?? '',
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      isHost: player.isHost,
      connected: player.connected,
    })),
    columns: room.columns,
    totalRounds: room.totalRounds,
    currentRound: room.currentRound,
    letter: room.letter,
    drawReel: room.phase === 'drawing' ? room.drawReel : [],
    answers,
    scores: room.scores,
    confirmed: room.confirmed,
    totals: room.totals,
    roundPoints: room.roundPoints,
    stoppedBy: room.stoppedBy,
    usedLetters: room.usedLetters,
    accepted: room.accepted,
    maxPlayers: MAX_PLAYERS,
  }
}
