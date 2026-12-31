export type Video = { kind: 'youtube'; id: string } | { kind: 'file'; url: string }

const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']

/** Turns a pasted link into a video, or null if we can't play it. The server and the browser both use this. */
export function parseVideo(link: string): Video | null {
  if (link.length > 2000 || !URL.canParse(link)) return null
  const url = new URL(link)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  if (YOUTUBE_HOSTS.includes(url.hostname)) {
    const id =
      url.hostname === 'youtu.be'
        ? url.pathname.slice(1)
        : (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1])
    return id && /^[\w-]{11}$/.test(id) ? { kind: 'youtube', id } : null
  }
  return /\.(mp4|webm)$/i.test(url.pathname) ? { kind: 'file', url: url.href } : null
}
