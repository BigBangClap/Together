import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseVideo } from './video.ts'

test('reads YouTube links in every common form', () => {
  for (const link of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&t=30s',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ?feature=share',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
  ]) {
    assert.deepEqual(parseVideo(link), { kind: 'youtube', id: 'dQw4w9WgXcQ' }, link)
  }
})

test('reads direct MP4 and WebM links', () => {
  assert.deepEqual(parseVideo('https://example.com/a/film.mp4?key=1'), { kind: 'file', url: 'https://example.com/a/film.mp4?key=1' })
  assert.deepEqual(parseVideo('http://example.com/film.WEBM'), { kind: 'file', url: 'http://example.com/film.WEBM' })
})

test('refuses everything else', () => {
  for (const link of [
    '',
    'cats',
    'javascript:alert(1)//.mp4',
    'data:video/mp4;base64,AAAA.mp4',
    'file:///home/film.mp4',
    'https://example.com/film.mkv',
    'https://www.youtube.com/@somebody',
    'https://youtu.be/dQw4w9WgXcQ/../../evil',
    'https://www.youtube.com/watch?v="><script>',
    'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'https://example.com/' + 'x'.repeat(2000) + '.mp4',
  ]) {
    assert.equal(parseVideo(link), null, link)
  }
})
