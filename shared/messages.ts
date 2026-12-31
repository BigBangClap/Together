import type { Person } from './person.ts'

export type JoinRequest = { roomId: string; name: string; hostKey?: string }

export type BrowserToServer = {
  createRoom: (reply: (room: { roomId: string; hostKey: string }) => void) => void
  joinRoom: (request: JoinRequest, reply: (result: { error?: string }) => void) => void
  setVideo: (link: string, reply: (result: { error?: string }) => void) => void
}

export type ServerToBrowser = {
  people: (people: Person[]) => void
  video: (link: string | null) => void
}
