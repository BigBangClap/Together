import { useEffect, useState } from 'react'
import { socket } from '../shared/socket.ts'

// Time to switch to the Netflix tab, then one step a second.
const READY = 5
const STEPS = ['3', '2', '1', 'Press play!']
const END = READY + STEPS.length + 2

let audio: AudioContext | undefined

/** Beeps on 3, 2 and 1, then a higher, longer one. Planned up front, so they are on time in a background tab. */
function beep() {
  audio ??= new AudioContext()
  void audio.resume()
  for (const [i, step] of STEPS.entries()) {
    const last = i === STEPS.length - 1
    const at = audio.currentTime + READY + i
    const tone = new OscillatorNode(audio, { frequency: last ? 880 : 440 })
    tone.connect(new GainNode(audio, { gain: 0.2 })).connect(audio.destination)
    tone.start(at)
    tone.stop(at + (last ? 0.6 : 0.15))
  }
}

export function Countdown() {
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [text, setText] = useState('')

  useEffect(() => {
    // A second countdown is ignored while one is running.
    if (startedAt === null) {
      const start = () => {
        setStartedAt(performance.now())
        setText('Get ready')
        beep()
      }
      socket.on('countdown', start)
      return () => void socket.off('countdown', start)
    }
    const timer = setInterval(() => {
      const seconds = (performance.now() - startedAt) / 1000
      if (seconds >= END) setStartedAt(null)
      setText(seconds >= END ? '' : seconds < READY ? 'Get ready' : STEPS[Math.min(Math.floor(seconds - READY), STEPS.length - 1)])
    }, 50)
    return () => clearInterval(timer)
  }, [startedAt])

  return (
    <p className="note countdown" role="status">
      {text}
    </p>
  )
}
