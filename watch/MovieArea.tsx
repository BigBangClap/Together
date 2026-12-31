import { useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react'
import type { Playback, QueueItem } from '../shared/messages.ts'
import { socket } from '../shared/socket.ts'
import { Countdown } from './Countdown.tsx'
import { filePlayer, openYouTube } from './players.ts'
import { QueueList } from './QueueList.tsx'
import { createSync, type Player } from './sync.ts'
import { parseVideo } from './video.ts'

/** What the room is playing, and when (performance.now) this browser heard about it. */
export type RoomVideo = Playback & { at: number }

type Props = { video: RoomVideo; isHost: boolean }

export function MovieArea({ video, queue, isHost, hostHere }: { video: RoomVideo | null; queue: QueueItem[]; isHost: boolean; hostHere: boolean }) {
  return (
    <section className="movie" aria-label="Movie">
      <PickVideo isHost={isHost} />
      <Countdown />
      {!isHost && hostHere && video && <p className="note">The host controls play, pause and skip.</p>}
      {!hostHere && (
        <p className="note">
          The host isn't here. <button onClick={() => socket.emit('takeOver')}>Become host</button>
        </p>
      )}
      {video ? <VideoPlayer key={video.link} video={video} isHost={isHost} /> : <p>{isHost ? 'Paste a link to start. For Netflix and similar, everyone opens it on their own, then you press Start countdown.' : 'Waiting for the host to pick a video'}</p>}
      <QueueList queue={queue} isHost={isHost} />
    </section>
  )
}

function PickVideo({ isHost }: { isHost: boolean }) {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  function submit(event: SubmitEvent) {
    event.preventDefault()
    const showNow = event.submitter?.getAttribute('value') === 'show'
    setSending(true)
    socket.emit(showNow ? 'setVideo' : 'addToQueue', link, (result) => {
      setSending(false)
      setError(result.error ?? '')
      // Keep a new link pasted while we waited.
      if (!result.error) setLink((now) => (now === link ? '' : now))
    })
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="link">Video link</label>
      <input id="link" name="link" type="url" autoComplete="off" required placeholder="YouTube, or a link ending in .mp4 or .webm" value={link} onChange={(e) => setLink(e.target.value)} />
      {isHost && (
        <button value="show" disabled={sending}>
          Show video
        </button>
      )}
      <button className={isHost ? 'quiet' : undefined} disabled={sending}>
        Add to queue
      </button>
      {isHost && (
        <button type="button" className="quiet" onClick={() => socket.emit('startCountdown')}>
          Start countdown
        </button>
      )}
      <span role="alert">{error}</span>
    </form>
  )
}

function VideoPlayer({ video, isHost }: Props) {
  const source = parseVideo(video.link)
  if (source?.kind === 'youtube') return <YouTubeVideo id={source.id} video={video} isHost={isHost} />
  if (source?.kind === 'file') return <FileVideo url={source.url} video={video} isHost={isHost} />
  return <LoadError />
}

function FileVideo({ url, ...props }: Props & { url: string }) {
  const [element, setElement] = useState<HTMLVideoElement | null>(null)
  const [failed, setFailed] = useState(false)
  const player = useMemo(() => element && filePlayer(element), [element])
  const stuck = useSync(player, props)

  if (failed) return <LoadError />
  return (
    <>
      <StuckNote stuck={stuck} />
      <video ref={setElement} src={url} controls playsInline controlsList="noplaybackrate" onError={() => setFailed(true)} />
    </>
  )
}

function YouTubeVideo({ id, ...props }: Props & { id: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<Player | null>(null)
  const [failed, setFailed] = useState(false)
  const stuck = useSync(player, props)

  useEffect(() => {
    const { position, playing, at } = props.video
    const start = position + (playing ? (performance.now() - at) / 1000 : 0)
    const close = openYouTube(box.current!, id, start, setPlayer, () => setFailed(true))
    return () => {
      setPlayer(null)
      close()
    }
  }, [id])

  if (failed) return <LoadError />
  return (
    <>
      <StuckNote stuck={stuck} />
      <div className="youtube" ref={box} />
    </>
  )
}

function useSync(player: Player | null, props: Props) {
  const [stuck, setStuck] = useState(false)
  const sync = useRef<ReturnType<typeof createSync>>(null)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    if (!player) return
    sync.current = createSync(player, () => latest.current.isHost, (state, ended) => {
      socket.emit('setPlayback', state)
      if (ended) socket.emit('videoEnded', latest.current.video.link)
    })
    const timer = setInterval(() => setStuck(sync.current!.tick(performance.now())), 250)
    return () => clearInterval(timer)
  }, [player])

  useEffect(() => {
    if (!player) return
    const { video, isHost } = latest.current
    sync.current!.set(video, video.at)
    // The host's browser starts the next video, and the room follows once it is really playing.
    if (video.autoplay && isHost) player.play()
  }, [player, props.video])

  return stuck
}

function StuckNote({ stuck }: { stuck: boolean }) {
  return (
    <p className="note" role="status">
      {stuck && "The room is watching, but your video hasn't started. Press play on it."}
    </p>
  )
}

function LoadError() {
  return <p role="alert">This video did not load. The link may be wrong or private, or your browser can't play this file.</p>
}
