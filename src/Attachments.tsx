import { supabase } from './supabase'

export type Att = { id: string; message_id: string; conversation_id: string; path: string; file_name: string; mime: string; size: number }
export const MAX_BYTES = 50 * 1024 * 1024
export const isImg = (m: string) => /^image\/(jpeg|png|webp|gif)$/.test(m)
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

export function AttView({ a, url }: { a: Att; url?: string }) {
  const info = <div className="attinfo"><span className="attname">{a.file_name}</span><small>{fmtSize(a.size)}</small>
    <button className="ghost" onClick={() => download(a)} aria-label={`Download ${a.file_name}`}>Download</button></div>
  if (isImg(a.mime)) return (
    <div className="att">{url ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={a.file_name} loading="lazy" className="attimg" /></a> : <div className="attph">Loading…</div>}{info}</div>)
  if (isVid(a.mime)) return (
    <div className="att">{url ? <video src={url} controls preload="metadata" playsInline className="attimg" /> : <div className="attph">Loading…</div>}{info}</div>)
  return (
    <div className="att file"><span className="fileicon" aria-hidden>{(a.file_name.split('.').pop() ?? 'file').slice(0, 4).toUpperCase()}</span>{info}</div>)
}
