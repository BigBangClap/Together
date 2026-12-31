import type { Player } from './sync.ts'

export function filePlayer(video: HTMLVideoElement): Player {
  return {
    read: () => ({
      playing: video.paused ? false : video.seeking || video.readyState < video.HAVE_FUTURE_DATA ? null : true,
      position: video.readyState >= video.HAVE_METADATA ? video.currentTime : null,
      duration: video.duration || 0,
      ended: video.ended,
    }),
    // A refusal shows up as "not playing" in the next reading.
    play: () => void video.play().catch(() => {}),
    pause: () => video.pause(),
    seek: (position) => void (video.currentTime = position),
  }
}

let api: Promise<void> | undefined
function loadYouTube() {
  return (api ??= new Promise((resolve, reject) => {
    ;(window as { onYouTubeIframeAPIReady?: () => void }).onYouTubeIframeAPIReady = resolve
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      api = undefined
      reject(new Error('YouTube did not load'))
    }
    document.head.append(script)
  }))
}

/** Puts a YouTube player inside `box`. Returns a function that removes it. */
export function openYouTube(box: HTMLElement, id: string, start: number, onReady: (player: Player) => void, onFail: () => void) {
  let closed = false
  let yt: YT.Player | undefined
  loadYouTube().then(() => {
    if (closed) return
    const place = document.createElement('div')
    box.append(place)
    yt = new YT.Player(place, {
      videoId: id,
      width: '100%',
      height: '100%',
      playerVars: { start: Math.floor(start), origin: location.origin, playsinline: 1 },
      events: { onReady: () => !closed && onReady(youTubePlayer(yt!)) },
    })
  }, onFail)
  return () => {
    closed = true
    yt?.destroy()
    box.replaceChildren()
  }
}

function youTubePlayer(yt: YT.Player): Player {
  return {
    read: () => {
      const state = yt.getPlayerState()
      return {
        playing: state === YT.PlayerState.BUFFERING ? null : state === YT.PlayerState.PLAYING,
        // Skipping in a video that hasn't started would start it, so report no position until then.
        position: state === YT.PlayerState.UNSTARTED || state === YT.PlayerState.CUED ? null : yt.getCurrentTime(),
        duration: yt.getDuration(),
        ended: state === YT.PlayerState.ENDED,
      }
    },
    play: () => yt.playVideo(),
    pause: () => yt.pauseVideo(),
    seek: (position) => yt.seekTo(position, true),
  }
}
