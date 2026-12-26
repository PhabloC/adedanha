import { useEffect, useMemo, useState } from 'react'
import { startsWithRoundLetter } from '@shared/letter'
import { SUGGESTED_COLUMNS, type PublicRoom, type ScoreValue } from '@shared/types'
import { SESSION_KEY, serverConfigured, socket, type Session } from './socket'

function readSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

function saveSession(session: Session | null) {
  if (!session) sessionStorage.removeItem(SESSION_KEY)
  else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

function playerLabel(player: { name: string; isHost: boolean; connected: boolean }) {
  return `${player.name}${player.isHost ? ' · anfitrião' : ''}${player.connected ? '' : ' · desconectado'}`
}

export default function App() {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [room, setRoom] = useState<PublicRoom | null>(null)
  const [error, setError] = useState('')
  const [draftColumns, setDraftColumns] = useState<string[]>(['Nome', 'Cidade', 'Animal', 'Objeto'])
  const [customColumn, setCustomColumn] = useState('')
  const [rounds, setRounds] = useState(5)
  const [reelLetter, setReelLetter] = useState('')
  const [revealCount, setRevealCount] = useState(0)

  const you = room?.players.find((player) => player.id === room.you)
  const isHost = Boolean(you?.isHost)
  const stoppedBy = room?.players.find((player) => player.id === room.stoppedBy)

  useEffect(() => {
    const onState = (next: PublicRoom) => {
      setRoom(next)
      setError('')
      if (next.columns.length > 0) {
        setDraftColumns(next.columns.map((column) => column.label))
        setRounds(next.totalRounds)
      }
    }
    const onJoined = (session: Session) => {
      saveSession(session)
    }
    const onLeft = () => {
      saveSession(null)
      setRoom(null)
    }
    const onError = ({ message }: { message: string }) => {
      setError(message)
      if (message === 'Sala não encontrada.' || message === 'Jogador não encontrado nessa sala.') {
        saveSession(null)
        setRoom(null)
      }
    }
    const onConnect = () => {
      setError((current) =>
        current === 'Não conectou no servidor. Tente de novo em instantes.' ||
        current === 'O jogo ainda não está ligado ao armazenamento das salas.' ||
        current === 'Não conectou no armazenamento das salas.'
          ? ''
          : current,
      )
      const session = readSession()
      if (session) socket.emit('room:rejoin', session)
    }
    const onConnectError = (error: Error) => {
      const message = error.message?.trim()
      setError(message && message !== 'websocket error' ? message : 'Não conectou no servidor. Tente de novo em instantes.')
    }

    socket.on('room:state', onState)
    socket.on('room:joined', onJoined)
    socket.on('room:left', onLeft)
    socket.on('room:error', onError)
    socket.on('connect', onConnect)
    socket.on('connect_error', onConnectError)
    if (socket.connected) onConnect()

    return () => {
      socket.off('room:state', onState)
      socket.off('room:joined', onJoined)
      socket.off('room:left', onLeft)
      socket.off('room:error', onError)
      socket.off('connect', onConnect)
      socket.off('connect_error', onConnectError)
    }
  }, [])

  useEffect(() => {
    if (!room) return
    const timer = window.setInterval(() => {
      socket.emit('room:sync')
    }, 1000)
    return () => window.clearInterval(timer)
  }, [room?.code])

  useEffect(() => {
    if (room?.phase !== 'drawing' || room.drawReel.length === 0) return
    let index = 0
    setReelLetter(room.drawReel[0])
    const timer = window.setInterval(() => {
      index += 1
      if (index >= room.drawReel.length) {
        window.clearInterval(timer)
        setReelLetter(room.letter ?? '')
        return
      }
      setReelLetter(room.drawReel[index])
    }, 120)
    return () => window.clearInterval(timer)
  }, [room?.phase, room?.drawReel, room?.letter])

  const ranking = useMemo(() => {
    if (!room) return []
    return [...room.players].sort((a, b) => (room.totals[b.id] ?? 0) - (room.totals[a.id] ?? 0))
  }, [room])

  const revealOrder = useMemo(() => {
    if (!room) return []
    return [...room.players].sort((a, b) => (room.totals[a.id] ?? 0) - (room.totals[b.id] ?? 0))
  }, [room])

  const topScore = room ? Math.max(0, ...room.players.map((player) => room.totals[player.id] ?? 0)) : 0
  const canFinish = Boolean(
    isHost && room && ['accept', 'drawing', 'playing', 'stopped', 'scoring', 'roundResult'].includes(room.phase),
  )

  useEffect(() => {
    if (room?.phase !== 'finished') {
      setRevealCount(0)
      return
    }
    setRevealCount(0)
    const total = room.players.length
    let shown = 0
    const timer = window.setInterval(() => {
      shown += 1
      setRevealCount(shown)
      if (shown >= total) window.clearInterval(timer)
    }, 750)
    return () => window.clearInterval(timer)
  }, [room?.phase, room?.code])

  function createRoom() {
    socket.emit('room:create', { name })
  }

  function joinRoom() {
    socket.emit('room:join', { name, code })
  }

  function leaveRoom() {
    socket.emit('room:leave')
  }

  function toggleColumn(label: string) {
    setDraftColumns((current) =>
      current.includes(label) ? current.filter((item) => item !== label) : [...current, label],
    )
  }

  function addCustomColumn() {
    const label = customColumn.trim()
    if (!label) return
    setDraftColumns((current) => (current.includes(label) ? current : [...current, label]))
    setCustomColumn('')
  }

  if (!room) {
    return (
      <main className="sheet home">
        <p className="kicker">Caderno de Stop</p>
        <h1>Adedanha</h1>
        <p className="lead">Crie uma sala, chame a turma e escrevam antes do STOP.</p>
        <label>
          Seu nome
          <input
            value={name}
            maxLength={18}
            autoComplete="nickname"
            autoCapitalize="words"
            enterKeyHint="done"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') createRoom()
            }}
            placeholder="Como a turma te chama"
          />
        </label>
        <div className="home-actions">
          <button className="primary" type="button" onClick={createRoom} disabled={!serverConfigured}>
            Criar sala
          </button>
          <div className="join-row">
            <input
              value={code}
              maxLength={4}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              onKeyDown={(event) => {
                if (event.key === 'Enter') joinRoom()
              }}
              placeholder="Código"
            />
            <button type="button" onClick={joinRoom} disabled={!serverConfigured}>
              Entrar
            </button>
          </div>
        </div>
        {error && <p className="error">{error}</p>}
      </main>
    )
  }

  return (
    <main className={`sheet ${room.phase === 'playing' || room.phase === 'scoring' ? 'compact' : ''}`}>
      <header className="top">
        <div>
          <p className="kicker">Sala {room.code}</p>
          <h1>Adedanha</h1>
        </div>
        <div className="top-side">
          <div className="scoreboard">
            {ranking.map((player) => (
              <span key={player.id} className={`${player.id === room.you ? 'me' : ''} ${player.connected ? '' : 'off'}`}>
                {player.name} <strong>{room.totals[player.id] ?? 0}</strong>
                {player.connected ? '' : ' · desconectado'}
              </span>
            ))}
          </div>
          <div className="top-actions">
            {canFinish && (
              <button className="finish" type="button" onClick={() => socket.emit('game:finish')}>
                Finalizar partida
              </button>
            )}
            <button className="leave" type="button" onClick={leaveRoom}>
              Sair
            </button>
          </div>
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      {['waiting', 'setup', 'ready'].includes(room.phase) && (
        <section className="panel">
          <h2>Jogadores {room.players.length}/{room.maxPlayers}</h2>
          <ul className="people">
            {room.players.map((player) => (
              <li key={player.id} className={player.connected ? '' : 'off'}>
                {playerLabel(player)}
              </li>
            ))}
          </ul>

          {isHost ? (
            <>
              <h2>Colunas</h2>
              <p className="hint">Toque para escolher. Dá para misturar sugestões e colunas suas.</p>
              <div className="chips">
                {SUGGESTED_COLUMNS.map((label) => (
                  <button
                    key={label}
                    type="button"
                    className={draftColumns.includes(label) ? 'chip on' : 'chip'}
                    onClick={() => toggleColumn(label)}
                  >
                    {label}
                  </button>
                ))}
                {draftColumns
                  .filter((label) => !SUGGESTED_COLUMNS.includes(label))
                  .map((label) => (
                    <button key={label} type="button" className="chip on" onClick={() => toggleColumn(label)}>
                      {label}
                    </button>
                  ))}
              </div>
              <div className="join-row">
                <input
                  value={customColumn}
                  maxLength={24}
                  enterKeyHint="done"
                  onChange={(event) => setCustomColumn(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') addCustomColumn()
                  }}
                  placeholder="Nova coluna"
                />
                <button type="button" onClick={addCustomColumn}>
                  Adicionar
                </button>
              </div>
              <label>
                Rodadas
                <select value={rounds} onChange={(event) => setRounds(Number(event.target.value))}>
                  <option value={3}>3</option>
                  <option value={5}>5</option>
                  <option value={7}>7</option>
                  <option value={10}>10</option>
                </select>
              </label>
              <button
                className="primary"
                type="button"
                onClick={() => socket.emit('room:columns', { labels: draftColumns, totalRounds: rounds })}
              >
                Salvar colunas
              </button>
              {room.phase === 'ready' && (
                <button className="primary stopish" type="button" onClick={() => socket.emit('game:start')}>
                  Iniciar jogada
                </button>
              )}
            </>
          ) : (
            <p className="hint">
              {room.columns.length > 0
                ? `Colunas: ${room.columns.map((column) => column.label).join(', ')}.`
                : 'Quem criou a sala está escolhendo as colunas.'}{' '}
              Espere o início da jogada.
            </p>
          )}
        </section>
      )}

      {room.phase === 'accept' && (
        <section className="panel center">
          <h2>A jogada vai começar</h2>
          <p>Colunas: {room.columns.map((column) => column.label).join(' · ')}</p>
          <ul className="people">
            {room.players.map((player) => (
              <li key={player.id} className={player.connected ? '' : 'off'}>
                {player.name}: {player.connected ? (room.accepted[player.id] ? 'pronto' : 'esperando') : 'desconectado'}
              </li>
            ))}
          </ul>
          {!isHost && !room.accepted[room.you] && (
            <button className="primary" type="button" onClick={() => socket.emit('game:accept')}>
              Aceitar jogada
            </button>
          )}
          {(isHost || room.accepted[room.you]) && <p className="hint">Esperando todo mundo aceitar.</p>}
        </section>
      )}

      {room.phase === 'drawing' && (
        <section className="overlay draw">
          <p>Sorteando a letra</p>
          <strong>{reelLetter}</strong>
        </section>
      )}

      {room.phase === 'playing' && (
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
              const value = room.answers[room.you]?.[column.id] ?? ''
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
                    onChange={(event) =>
                      socket.emit('game:answer', { columnId: column.id, value: event.target.value })
                    }
                  />
                  {wrongLetter && <small>Essa palavra não começa com {room.letter}.</small>}
                </label>
              )
            })}
          </div>
          <div className="dock">
            <button className="stop" type="button" onClick={() => socket.emit('game:stop')}>
              STOP
            </button>
          </div>
        </section>
      )}

      {room.phase === 'stopped' && (
        <section className="overlay stop-overlay">
          <strong>STOP</strong>
          <p>{stoppedBy ? `${stoppedBy.name} parou a rodada` : 'A rodada parou'}</p>
        </section>
      )}

      {room.phase === 'scoring' && (
        <section className="panel">
          <h2>
            Conferência · letra {room.letter}
          </h2>
          <p className="hint">Olhe as respostas. Marque 10 se só você escreveu aquela palavra, ou 5 se repetiu. Coluna vazia já vale 0.</p>
          {room.columns.map((column) => (
            <article key={column.id} className="review">
              <h3>{column.label}</h3>
              <ul>
                {room.players.map((player) => {
                  const answer = room.answers[player.id]?.[column.id]?.trim() || ''
                  const wrongLetter = Boolean(answer) && !startsWithRoundLetter(answer, room.letter)
                  return (
                    <li key={player.id} className={player.connected ? '' : 'off'}>
                      <span>
                        {player.name}
                        {player.connected ? '' : ' · desconectado'}
                      </span>
                      <b className={wrongLetter ? 'warn-text' : ''}>
                        {answer || '—'}
                        {wrongLetter ? ` · não começa com ${room.letter}` : ''}
                      </b>
                      <i>{room.scores[player.id]?.[column.id] ?? ''}</i>
                    </li>
                  )
                })}
              </ul>
              {!(room.answers[room.you]?.[column.id]?.trim()) ? (
                <p className="zero">Sua coluna vazia: 0</p>
              ) : (
                <div className="score-pick">
                  {([10, 5] as ScoreValue[]).map((points) => (
                    <button
                      key={points}
                      type="button"
                      className={room.scores[room.you]?.[column.id] === points ? 'chip on' : 'chip'}
                      disabled={room.confirmed[room.you]}
                      onClick={() => socket.emit('game:score', { columnId: column.id, points })}
                    >
                      {points}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
          <div className="dock">
            <button
              className="primary"
              type="button"
              disabled={room.confirmed[room.you]}
              onClick={() => socket.emit('game:confirm')}
            >
              {room.confirmed[room.you] ? 'Pontuação confirmada' : 'Confirmar minha pontuação'}
            </button>
          </div>
        </section>
      )}

      {room.phase === 'roundResult' && (
        <section className="panel center">
          <h2>Fim da rodada {room.currentRound}</h2>
          <ul className="people">
            {ranking.map((player) => (
              <li key={player.id} className={player.connected ? '' : 'off'}>
                {player.name}: +{room.roundPoints[player.id] ?? 0} · total {room.totals[player.id] ?? 0}
                {player.connected ? '' : ' · desconectado'}
              </li>
            ))}
          </ul>
          <p className="hint">A próxima letra sai em instantes.</p>
        </section>
      )}

      {room.phase === 'finished' && (
        <section className="panel finale">
          <h2>Fim de jogo</h2>
          <ol className="podium">
            {revealOrder.map((player, index) => {
              const visible = index < revealCount
              const winner = visible && revealCount >= revealOrder.length && (room.totals[player.id] ?? 0) === topScore
              return (
                <li
                  key={player.id}
                  className={`podium-card ${visible ? 'in' : ''} ${winner ? 'winner' : ''} ${player.connected ? '' : 'off'}`}
                >
                  <span>{player.name}</span>
                  <strong>{room.totals[player.id] ?? 0}</strong>
                  {winner && <em>Maior pontuação</em>}
                </li>
              )
            })}
          </ol>
          {revealCount >= revealOrder.length && (
            <>
              {isHost ? (
                <button className="primary" type="button" onClick={() => socket.emit('game:rematch')}>
                  Nova partida
                </button>
              ) : (
                <p className="hint">Espere o anfitrião começar uma nova partida.</p>
              )}
              <button type="button" onClick={leaveRoom}>
                Sair
              </button>
            </>
          )}
        </section>
      )}
    </main>
  )
}
