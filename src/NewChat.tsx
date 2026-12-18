import { useState } from 'react'
import { supabase } from './supabase'
import { Avatar, Prof } from './Profile'

type Found = { id: string; numeric_id: number; display_name: string; username: string; avatar_url: string | null }

export default function NewChat({ contacts, online, onClose, onChat, onCreateGroup, onRemoveContact }: {
  contacts: Prof[]; online: Set<string>; onClose: () => void; onChat: (numericId: number) => void
  onCreateGroup: (name: string, ids: string[]) => Promise<string | null>; onRemoveContact: (id: string) => void
}) {
  const [mode, setMode] = useState<'menu' | 'group'>('menu')
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Found[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [gname, setGname] = useState('')
  const [pick, setPick] = useState<string[]>([])

  async function search(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setFound(null)
    if (!q.trim()) return
    setBusy(true)
    const { data, error } = await supabase.rpc('find_user', { q })
    setBusy(false)
    if (error) return setErr('Search failed. Try again.')
    setFound((data ?? []) as Found[])
  }
  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    const m = await onCreateGroup(gname, pick)
    setBusy(false)
    if (m) setErr(m)
  }
  const sorted = [...contacts].sort((a, b) => a.display_name.localeCompare(b.display_name))

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet left" role="dialog" aria-modal="true" aria-label={mode === 'group' ? 'New group' : 'New chat'} onClick={e => e.stopPropagation()}>
        <button className="icon close" aria-label="Close" onClick={onClose}>✕</button>
        {mode === 'menu' ? (
          <>
            <h2>New chat</h2>
            <form className="findbox" onSubmit={search}>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find someone by @username or ID" aria-label="Username or ID" autoCapitalize="none" autoFocus />
              <button className="save" disabled={busy || !q.trim()}>{busy && !found ? '…' : 'Find'}</button>
            </form>
            {err && <p role="alert" className="err">{err}</p>}
            {found && found.length === 0 && <p className="hint">No one found with that username or ID.</p>}
            {found?.map(f => (
              <button key={f.id} className="trow" onClick={() => onChat(f.numeric_id)}>
                <Avatar name={f.display_name} url={f.avatar_url} /><span className="grow"><b>{f.display_name}</b><small>@{f.username} · ID {f.numeric_id}</small></span><span className="pill">Message</span>
              </button>))}
            <button className="trow" onClick={() => { setMode('group'); setErr('') }}>
              <span className="av grp" aria-hidden>👥</span><span className="grow"><b>New group</b><small>Chat with several people</small></span>
            </button>
            <h3>Your contacts · {sorted.length}</h3>
            {sorted.length === 0 && <p className="hint">No contacts yet. Search for a friend above and they'll be saved here when you message them.</p>}
            <ul className="tlist">
              {sorted.map(c => (
                <li key={c.id}>
                  <button className="trow" onClick={() => onChat(c.numeric_id)}>
                    <Avatar name={c.display_name} url={c.avatar_url} online={online.has(c.id)} />
                    <span className="grow"><b>{c.display_name}</b><small>@{c.username}</small></span>
                  </button>
                  <button className="ghost" aria-label={`Remove ${c.display_name} from contacts`} onClick={() => confirm(`Remove ${c.display_name} from your contacts? Your chat stays.`) && onRemoveContact(c.id)}>Remove</button>
                </li>))}
            </ul>
          </>
        ) : (
          <form onSubmit={create}>
            <h2>New group</h2>
            <label className="plainlabel">Group name
              <input value={gname} onChange={e => setGname(e.target.value)} maxLength={60} placeholder="For example: Family" autoFocus /></label>
            <h3>Add people · {pick.length} selected</h3>
            {sorted.length === 0 && <p className="hint">You need at least one contact first. Go back and find someone by @username.</p>}
            <ul className="tlist">
              {sorted.map(c => (
                <li key={c.id}><label className="trow">
                  <input type="checkbox" checked={pick.includes(c.id)} onChange={e => setPick(p => e.target.checked ? [...p, c.id] : p.filter(x => x !== c.id))} />
                  <Avatar name={c.display_name} url={c.avatar_url} /><span className="grow"><b>{c.display_name}</b><small>@{c.username}</small></span>
                </label></li>))}
            </ul>
            {err && <p role="alert" className="err">{err}</p>}
            <button className="save" disabled={busy || !gname.trim() || pick.length === 0}>{busy ? 'Creating…' : 'Create group'}</button>
            <button type="button" className="ghost wide" onClick={() => setMode('menu')}>Back</button>
          </form>)}
      </div>
    </div>)
}
