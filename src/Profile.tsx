import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Prof = { id: string; numeric_id: number; display_name: string; avatar_url: string | null; about: string | null; location: string | null; created_at: string }

export function Avatar({ name, url, online }: { name: string; url?: string | null; online?: boolean }) {
  return <span className="av" aria-hidden>{url ? <img src={url} alt="" /> : name.slice(0, 1).toUpperCase()}{online && <i className="dot" />}</span>
}

async function squareJpeg(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height), out = Math.min(512, side)
  const c = document.createElement('canvas'); c.width = c.height = out
  c.getContext('2d')!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out)
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.85))
}
const oldPath = (url: string | null) => { const i = url?.indexOf('/avatars/') ?? -1; return url && i >= 0 ? url.slice(i + 9) : null }

export function ProfileSheet({ p, isMe, online, onClose, onMessage, onSaved }:
  { p: Prof; isMe: boolean; online: boolean; onClose: () => void; onMessage: () => void; onSaved: (p: Prof) => void }) {
  const [name, setName] = useState(p.display_name)
  const [about, setAbout] = useState(p.about ?? '')
  const [loc, setLoc] = useState(p.location ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setOk(false)
    const { data, error } = await supabase.from('profiles')
      .update({ display_name: name.trim(), about: about.trim() || null, location: loc.trim() || null }).eq('id', p.id).select().single()
    setBusy(false)
    if (error || !data) return setErr('Could not save. Check your name (1–40 characters) and try again.')
    onSaved(data as Prof); setOk(true)
  }
  async function setPhoto(f?: File) {
    if (!f) return
    if (!f.type.startsWith('image/')) return setErr('Choose an image file.')
    setBusy(true); setErr('')
    try {
      const path = `${p.id}/${crypto.randomUUID()}.jpg`
      const { error } = await supabase.storage.from('avatars').upload(path, await squareJpeg(f), { contentType: 'image/jpeg' })
      if (error) throw error
      const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
      const { data, error: e2 } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', p.id).select().single()
      if (e2 || !data) throw e2
      const old = oldPath(p.avatar_url); if (old) await supabase.storage.from('avatars').remove([old])
      onSaved(data as Prof)
    } catch { setErr('Could not update your photo. Try a different image.') }
    setBusy(false)
  }
  async function removePhoto() {
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', p.id).select().single()
    if (error || !data) setErr('Could not remove your photo.')
    else { const old = oldPath(p.avatar_url); if (old) await supabase.storage.from('avatars').remove([old]); onSaved(data as Prof) }
    setBusy(false)
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${p.display_name}'s profile`} onClick={e => e.stopPropagation()}>
        <button className="icon close" aria-label="Close profile" onClick={onClose}>✕</button>
        <div className="bigav">{p.avatar_url ? <img src={p.avatar_url} alt={`${p.display_name}'s profile picture`} /> : <span aria-hidden>{p.display_name.slice(0, 1).toUpperCase()}</span>}</div>
        {isMe ? (
          <>
            <div className="photoacts">
              <label className="ghost filebtn">Change photo<input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={e => { setPhoto(e.target.files?.[0]); e.target.value = '' }} /></label>
              {p.avatar_url && <button className="ghost" disabled={busy} onClick={removePhoto}>Remove</button>}
            </div>
            <form className="pform" onSubmit={save}>
              <label>Name<input value={name} onChange={e => setName(e.target.value)} maxLength={40} required /></label>
              <label>About<input value={about} onChange={e => setAbout(e.target.value)} maxLength={160} placeholder="A short bio" /></label>
              <label>Location (optional, shown to members)<input value={loc} onChange={e => setLoc(e.target.value)} maxLength={60} placeholder="City or country, if you want" /></label>
              <button className="save" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save changes'}</button>
            </form>
            {ok && <p role="status" className="okmsg">Saved.</p>}
          </>
        ) : (
          <>
            <h2>{p.display_name}</h2>
            <p className="status">{online ? 'Online' : 'Offline'}</p>
            {p.about && <p>{p.about}</p>}
            {p.location && <p><small>Location (set by them)</small><br />{p.location}</p>}
            <button className="save" onClick={onMessage}>Send message</button>
          </>
        )}
        <dl className="facts">
          <dt>ID</dt><dd>{p.numeric_id} <button className="ghost" onClick={() => navigator.clipboard.writeText(String(p.numeric_id))}>Copy</button></dd>
          <dt>Member since</dt><dd>{new Date(p.created_at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
        </dl>
        {err && <p role="alert" className="err">{err}</p>}
      </div>
    </div>
  )
}
