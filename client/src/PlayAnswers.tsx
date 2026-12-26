import { useEffect, useRef, useState, type RefObject } from 'react'
import { startsWithRoundLetter } from '@shared/letter'
import type { PublicRoom } from '@shared/types'
import { socket } from './socket'

const SAVE_DELAY = 200

export default function PlayAnswers({
  room,
  flushRef,
}: {
  room: PublicRoom
  flushRef: RefObject<(() => void) | null>
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({
    ...(room.answers[room.you] ?? {}),
  }))
  const latest = useRef(answers)
  const pending = useRef<Record<string, string>>({})
  const edited = useRef<Record<string, string>>({})
  const timer = useRef<number | null>(null)
  const awaitingRejoin = useRef(!socket.connected)
  const code = room.code
  const round = room.currentRound

  function flush() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    if (!socket.connected || awaitingRejoin.current) return
    const batch = pending.current
    if (Object.keys(batch).length === 0) return
    pending.current = {}
    socket.emit('game:answers', { round, answers: batch })
  }

  const flushCurrent = useRef(flush)
  flushCurrent.current = flush

  useEffect(() => {
    const run = () => flushCurrent.current()
    flushRef.current = run

    const onDisconnect = () => {
      awaitingRejoin.current = true
      pending.current = { ...edited.current, ...pending.current }
    }
    const onConnect = () => {
      awaitingRejoin.current = true
    }
    const onState = (next: PublicRoom) => {
      if (!awaitingRejoin.current || !socket.connected) return
      if (next.code !== code || next.currentRound !== round || next.phase !== 'playing') return
      awaitingRejoin.current = false
      pending.current = { ...edited.current, ...pending.current }
      run()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') run()
    }

    socket.on('disconnect', onDisconnect)
    socket.on('connect', onConnect)
    socket.on('room:state', onState)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      socket.off('disconnect', onDisconnect)
      socket.off('connect', onConnect)
      socket.off('room:state', onState)
      document.removeEventListener('visibilitychange', onVisibility)
      if (flushRef.current === run) flushRef.current = null
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [code, round, flushRef])

  function change(columnId: string, value: string) {
    const next = { ...latest.current, [columnId]: value }
    latest.current = next
    setAnswers(next)
    pending.current[columnId] = value
    edited.current[columnId] = value
    if (timer.current === null) {
      timer.current = window.setTimeout(() => {
        timer.current = null
        flushCurrent.current()
      }, SAVE_DELAY)
    }
  }

  return (
    <section className="panel play">
      <div className="letter-banner">
        <span>Letra</span>
        <strong>{room.letter}</strong>
        <em>
          Rodada {room.currentRound}/{room.totalRounds}
        </em>
      </div>
      <p className="hint">Escreva em qualquer coluna, na ordem que quiser.</p>
      <div className="columns">
        {room.columns.map((column) => {
          const value = answers[column.id] ?? ''
          const wrongLetter = !startsWithRoundLetter(value, room.letter)
          return (
            <label key={column.id} className={`column-card ${wrongLetter ? 'warn' : ''}`}>
              {column.label}
              <input
                value={value}
                maxLength={40}
                autoCapitalize="words"
                autoCorrect="off"
                enterKeyHint="next"
                onChange={(event) => change(column.id, event.target.value)}
                onBlur={() => flushCurrent.current()}
              />
              {wrongLetter && <small>Essa palavra não começa com {room.letter}.</small>}
            </label>
          )
        })}
      </div>
      <div className="dock">
        <button
          className="stop"
          type="button"
          onClick={() => {
            if (timer.current !== null) {
              window.clearTimeout(timer.current)
              timer.current = null
            }
            pending.current = {}
            socket.emit('game:stop', { round, answers: edited.current })
          }}
        >
          STOP
        </button>
      </div>
    </section>
  )
}
