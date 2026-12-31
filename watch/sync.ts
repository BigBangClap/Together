import type { Playback } from '../shared/messages.ts'

/** `playing` is null while loading. `position` is null until the video has started or loaded. Times are in seconds. */
export type Reading = { playing: boolean | null; position: number | null; duration: number; ended: boolean }

export type Player = {
  read: () => Reading
  play: () => void
  pause: () => void
  seek: (position: number) => void
}

type RoomState = Pick<Playback, 'playing' | 'position'>

const MAX_DRIFT = 1
const RETRY = 5000

/**
 * Keeps one player in step with the room. Call `tick` a few times a second.
 * The host's own play, pause and skip are spotted by comparing readings, because YouTube has no "skipped" event.
 */
export function createSync(player: Player, isHost: () => boolean, send: (state: RoomState, ended: boolean) => void) {
  let room: RoomState = { playing: false, position: 0 }
  let roomAt = 0
  let last: { playing: boolean; position: number | null; at: number } = { playing: false, position: null, at: 0 }
  let playedAt = -Infinity
  let soughtAt = -Infinity
  let retry = RETRY
  let stoppedSince: number | null = null

  return {
    set(state: RoomState, at: number) {
      room = { playing: state.playing, position: state.position }
      roomAt = at
      playedAt = soughtAt = -Infinity
      retry = RETRY
    },

    /** Returns true when the video should be playing but won't start, usually because the browser blocked it. */
    tick(now: number): boolean {
      const { playing, position, duration, ended } = player.read()
      const clock = room.position + (room.playing ? (now - roomAt) / 1000 : 0)
      const expected = Math.min(clock, duration || Infinity)
      const drift = position === null ? 0 : Math.abs(position - expected)

      const toggled = playing !== null && playing !== last.playing && playing !== room.playing
      const moved = position === null || last.position === null ? 0 : position - last.position
      const skipped = (moved < -0.5 || moved > (now - last.at) / 1000 + 1) && drift > MAX_DRIFT
      last = { playing: playing ?? last.playing, position, at: now }

      if (isHost() && position !== null && (toggled || skipped)) {
        room = { playing: toggled ? playing : room.playing, position }
        roomAt = now
        stoppedSince = null
        send(room, toggled && ended)
        return false
      }

      // A guest skipped: bring them back now, without waiting.
      if (skipped) soughtAt = -Infinity

      // Playing again at the end would start the video over.
      const atEnd = room.playing && duration > 0 && expected >= duration - 0.5

      if (room.playing && playing === false && !atEnd) {
        stoppedSince ??= now
        if (now - playedAt >= 1000) {
          playedAt = now
          player.play()
        }
      } else {
        stoppedSince = null
      }
      // The host may have just pressed play on a video that is still loading, so leave that alone.
      if (!room.playing && (playing || (playing === null && !isHost()))) player.pause()

      if (drift <= MAX_DRIFT) {
        // Only count as caught up after staying in step for a while.
        if (now - soughtAt >= retry) retry = RETRY
      } else if (playing !== null && !atEnd && now - soughtAt >= retry) {
        // Wait longer each time, so a slow connection gets to play instead of skipping forever.
        if (soughtAt !== -Infinity) retry *= 2
        soughtAt = now
        player.seek(expected)
      }
      return stoppedSince !== null && now - stoppedSince > 3000
    },
  }
}
