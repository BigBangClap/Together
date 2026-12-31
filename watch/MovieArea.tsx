import { useState, type SubmitEvent } from 'react'
import { socket } from '../shared/socket.ts'
import { parseVideo } from './video.ts'

export function MovieArea({ link, isHost }: { link: string | null; isHost: boolean }) {
  return (
    <section className="movie" aria-label="Movie">
      {isHost && <PickVideo />}
      {link ? <Player key={link} link={link} /> : <p>{isHost ? 'Paste a link to start' : 'Waiting for the host to pick a video'}</p>}
    </section>
  )
}

function PickVideo() {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')

  function submit(event: SubmitEvent) {
    event.preventDefault()
    socket.emit('setVideo', link, (result) => {
      setError(result.error ?? '')
      if (!result.error) setLink('')
    })
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="link">Video link</label>
      <input id="link" name="link" type="url" autoComplete="off" required placeholder="YouTube, or a link ending in .mp4 or .webm" value={link} onChange={(e) => setLink(e.target.value)} />
      <button>Show video</button>
      <span role="alert">{error}</span>
    </form>
  )
}

function Player({ link }: { link: string }) {
  const [failed, setFailed] = useState(false)
  const video = parseVideo(link)

  if (video?.kind === 'youtube') {
    return (
      <iframe
        title="YouTube video"
        src={`https://www.youtube.com/embed/${video.id}`}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    )
  }
  if (!video || failed) return <p role="alert">This video did not load. The link may be wrong or private, or your browser can't play this file.</p>
  return <video src={video.url} controls onError={() => setFailed(true)} />
}
