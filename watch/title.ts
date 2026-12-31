import type { Video } from './video.ts'

/** A readable name for a video. Runs on the server. If YouTube doesn't answer, the video still gets a plain name. */
export async function videoTitle(video: Video): Promise<string> {
  if (video.kind === 'file') {
    const name = new URL(video.url).pathname.split('/').at(-1)!
    try {
      return decodeURIComponent(name).slice(0, 200)
    } catch {
      return name.slice(0, 200)
    }
  }
  try {
    const page = encodeURIComponent(`https://www.youtube.com/watch?v=${video.id}`)
    const answer = await fetch(`https://www.youtube.com/oembed?format=json&url=${page}`, { signal: AbortSignal.timeout(3000) })
    const { title } = (await answer.json()) as { title?: unknown }
    if (typeof title === 'string' && title) return title.slice(0, 200)
  } catch {
    // Fall through to the plain name.
  }
  return `YouTube video ${video.id}`
}
