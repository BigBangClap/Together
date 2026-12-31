import type { Person } from './person.ts'

export type JoinRequest = { roomId: string; name: string; hostKey?: string }

/** What the room is watching. `position` is in seconds, at the moment the message was sent. */
export type Playback = { link: string; playing: boolean; position: number }

export type BrowserToServer = {
  createRoom: (reply: (room: { roomId: string; hostKey: string }) => void) => void
  joinRoom: (request: JoinRequest, reply: (result: { error?: string }) => void) => void
  setVideo: (link: string, reply: (result: { error?: string }) => void) => void
  setPlayback: (state: { playing: boolean; position: number }) => void
  makeHost: (personId: string) => void
  /** Become host. Works only while the room has no host. */
  takeOver: () => void
  removePerson: (personId: string) => void
}

export type ServerToBrowser = {
  people: (people: Person[]) => void
  video: (video: Playback | null) => void
  /** You are now the host. Keep this key to stay host after a refresh. */
  hostKey: (key: string) => void
  /** The invite link changed because someone was removed. */
  roomMoved: (roomId: string) => void
  /** The host removed you. */
  removed: () => void
}
