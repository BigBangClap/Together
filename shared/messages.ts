import type { Person } from './person.ts'

export type JoinRequest = { roomId: string; name: string; hostKey?: string }

/**
 * What the room is watching. `position` is in seconds, at the moment the message was sent.
 * `autoplay` asks the host's browser to press play once the video is ready.
 */
export type Playback = { link: string; playing: boolean; position: number; autoplay?: boolean }

export type QueueItem = { id: number; link: string; title: string; addedBy: string }

export type BrowserToServer = {
  createRoom: (reply: (room: { roomId: string; hostKey: string }) => void) => void
  joinRoom: (request: JoinRequest, reply: (result: { error?: string }) => void) => void
  setVideo: (link: string, reply: (result: { error?: string }) => void) => void
  setPlayback: (state: { playing: boolean; position: number }) => void
  /** The video finished, so play the next one. Names the video, so a late message can't skip one. */
  videoEnded: (link: string) => void
  addToQueue: (link: string, reply: (result: { error?: string }) => void) => void
  playFromQueue: (itemId: number) => void
  removeFromQueue: (itemId: number) => void
  /** For Netflix and similar, where everyone presses play in their own app. */
  startCountdown: () => void
  makeHost: (personId: string) => void
  /** Become host. Works only while the room has no host. */
  takeOver: () => void
  removePerson: (personId: string) => void
}

export type ServerToBrowser = {
  people: (people: Person[]) => void
  video: (video: Playback | null) => void
  queue: (queue: QueueItem[]) => void
  countdown: () => void
  /** You are now the host. Keep this key to stay host after a refresh. */
  hostKey: (key: string) => void
  /** The invite link changed because someone was removed. */
  roomMoved: (roomId: string) => void
  /** The host removed you. */
  removed: () => void
}
