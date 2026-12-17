import { useEffect, useRef, useState } from 'react'

const MAX_MS = 10 * 60 * 1000
const pickMime = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
  .find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t))
const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

type St = 'idle' | 'rec' | 'paused' | 'preview'

export default function Recorder({ onSend, onError }: { onSend: (file: File, durationMs: number) => void; onError: (m: string) => void }) {
  const [st, setSt] = useState<St>('idle')
  const [ms, setMs] = useState(0)
  const [url, setUrl] = useState('')
  const rec = useRef<MediaRecorder>()
  const stream = useRef<MediaStream>()
  const chunks = useRef<Blob[]>([])
  const blob = useRef<Blob>()
  const cancelled = useRef(false)
  const base = useRef(0)       // time recorded before the latest pause
  const startedAt = useRef(0)

  useEffect(() => { // live timer while recording
    if (st !== 'rec') return
    const iv = setInterval(() => {
      const t = base.current + (Date.now() - startedAt.current)
      setMs(t)
      if (t >= MAX_MS) stop()
    }, 200)
    return () => clearInterval(iv)
  }, [st])
  useEffect(() => () => { cancelled.current = true; stream.current?.getTracks().forEach(t => t.stop()); if (url) URL.revokeObjectURL(url) }, [])

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return onError('Voice recording is not supported on this device or browser.')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = s
      const mime = pickMime()
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined)
      chunks.current = []; cancelled.current = false; base.current = 0
      r.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data) }
      r.onstop = () => {
        s.getTracks().forEach(t => t.stop())
        if (cancelled.current) return
        const b = new Blob(chunks.current, { type: r.mimeType || mime || 'audio/webm' })
        blob.current = b; setUrl(URL.createObjectURL(b)); setSt('preview')
      }
      r.start(250); rec.current = r
      startedAt.current = Date.now(); setMs(0); setSt('rec')
    } catch (e) {
      const n = (e as DOMException).name
      onError(n === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in your settings and try again.'
        : n === 'NotFoundError' ? 'No microphone was found on this device.' : 'Could not start recording.')
    }
  }
  function pause() { rec.current?.pause(); base.current += Date.now() - startedAt.current; setSt('paused') }
  function resume() { rec.current?.resume(); startedAt.current = Date.now(); setSt('rec') }
  function stop() {
    if (st === 'rec') base.current += Date.now() - startedAt.current
    setMs(base.current)
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
  }
  function discard() {
    cancelled.current = true
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
    stream.current?.getTracks().forEach(t => t.stop())
    if (url) URL.revokeObjectURL(url)
    setUrl(''); blob.current = undefined; setSt('idle'); setMs(0)
  }
  function send() {
    const b = blob.current
    if (!b) return
    const type = (b.type || 'audio/webm').split(';')[0]
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
    onSend(new File([b], `voice-${Date.now()}.${ext}`, { type }), Math.max(1000, ms))
    discard()
  }

  if (st === 'idle') return (
    <button type="button" className="sendbtn" onClick={start} aria-label="Record a voice message">
      <svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.92V22h2v-3.08A7 7 0 0019 12z" fill="currentColor" /></svg>
    </button>)

  return (
    <div className="recbar" role="group" aria-label="Voice message recorder">
      <button type="button" className="icon" onClick={discard} aria-label="Cancel recording">🗑</button>
      {st === 'preview'
        ? <audio src={url} controls className="recaudio" />
        : <><span className={st === 'rec' ? 'recdot' : 'recdot off'} aria-hidden /><span className="rectime" aria-live="off">{fmt(ms)}</span>
            <span className="recwave" aria-hidden>{st === 'rec' ? 'Recording…' : 'Paused'}</span></>}
      {st === 'preview' && <span className="rectime">{fmt(ms)}</span>}
      {st === 'rec' && <button type="button" className="icon" onClick={pause} aria-label="Pause recording">❚❚</button>}
      {st === 'paused' && <button type="button" className="icon" onClick={resume} aria-label="Resume recording">●</button>}
      {(st === 'rec' || st === 'paused') && <button type="button" className="icon" onClick={stop} aria-label="Stop and preview">■</button>}
      {st === 'preview' && <button type="button" className="sendbtn" onClick={send} aria-label="Send voice message">
        <svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 20l18-8L3 4v6l11 2-11 2z" fill="currentColor" /></svg></button>}
    </div>)
}
