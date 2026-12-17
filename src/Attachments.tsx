import { useRef, useState } from 'react'
import { supabase } from './supabase'

export type Att = { id: string; message_id: string; conversation_id: string; path: string; file_name: string; mime: string; size: number; duration_ms?: number | null }
export const MAX_BYTES = 50 * 1024 * 1024
export const isImg = (m: string) => /^image\/(jpeg|png|webp|gif)$/.test(m)
export const isAudio = (m: string) => m.startsWith('audio/')
export const isVid = (m: string) => /^video\/(mp4|webm)$/.test(m)
export const fmtSize = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`

export async function uploadFile(path: string, file: File, onPct: (n: number) => void) {
  const { data, error } = await supabase.storage.from('attachments').createSignedUploadUrl(path)
  if (error || !data) throw error ?? new Error('no upload url')
  const { data: { session } } = await supabase.auth.getSession()
  try {
    await new Promise<void>((res, rej) => {
      const x = new XMLHttpRequest()
      x.open('PUT', data.signedUrl)
      x.setRequestHeader('x-upsert', 'false')
      x.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY as string)
      if (session) x.setRequestHeader('authorization', 'Bearer ' + session.access_token)
      x.upload.onprogress = e => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100))
      x.onload = () => (x.status < 300 ? res() : rej(new Error('upload ' + x.status)))
      x.onerror = () => rej(new Error('network'))
      const fd = new FormData(); fd.append('cacheControl', '3600'); fd.append('', file)
      x.send(fd)
    })
  } catch { // fallback without progress
    const { error: e2 } = await supabase.storage.from('attachments').upload(path, file, { contentType: file.type || 'application/octet-stream' })
    if (e2) throw e2
  }
  onPct(100)
}

// Files are only ever downloaded as attachments or shown with native image/video elements, never executed or rendered as pages.
export async function download(a: Att) {
  const { data } = await supabase.storage.from('attachments').createSignedUrl(a.path, 60, { download: a.file_name })
  if (data) window.location.href = data.signedUrl
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

function Voice({ a, url }: { a: Att; url?: string }) {
  const el = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const total = (a.duration_ms ?? 0) / 1000
  const toggle = () => { const x = el.current; if (!x) return; if (playing) x.pause(); else x.play().catch(() => {}) }
  return (
    <div className="voice">
      <button className="playbtn" onClick={toggle} disabled={!url} aria-label={playing ? 'Pause voice message' : 'Play voice message'}>{playing ? '❚❚' : '▶'}</button>
      <div className="vbar" role="progressbar" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(t)}
        onClick={e => { const x = el.current; if (!x || !total) return; const r = e.currentTarget.getBoundingClientRect(); x.currentTime = ((e.clientX - r.left) / r.width) * total }}>
        <i style={{ width: total ? `${Math.min(100, (t / total) * 100)}%` : '0%' }} />
      </div>
      <span className="vtime">{clock(playing || t > 0 ? t : total)}</span>
      {url && <audio ref={el} src={url} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setT(0) }}
        onTimeUpdate={e => setT(e.currentTarget.currentTime)} />}
    </div>)
}

export function AttView({ a, url }: { a: Att; url?: string }) {
  const info = <div className="attinfo"><span className="attname">{a.file_name}</span><small>{fmtSize(a.size)}</small>
    <button className="ghost" onClick={() => download(a)} aria-label={`Download ${a.file_name}`}>Download</button></div>
  if (isAudio(a.mime)) return <Voice a={a} url={url} />
  if (isImg(a.mime)) return (
    <div className="att">{url ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={a.file_name} loading="lazy" className="attimg" /></a> : <div className="attph">Loading…</div>}{info}</div>)
  if (isVid(a.mime)) return (
    <div className="att">{url ? <video src={url} controls preload="metadata" playsInline className="attimg" /> : <div className="attph">Loading…</div>}{info}</div>)
  return (
    <div className="att file"><span className="fileicon" aria-hidden>{(a.file_name.split('.').pop() ?? 'file').slice(0, 4).toUpperCase()}</span>{info}</div>)
}
