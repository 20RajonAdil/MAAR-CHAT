import { useState } from 'react'
import { supabase } from './supabase'
import { Avatar, Prof } from './Profile'

export default function GroupSheet({ conv, members, profs, meId, contacts, online, onClose, onChanged, onLeft, onProfile }: {
  conv: { id: string; name: string }; members: { user_id: string; role: string }[]; profs: Record<string, Prof>; meId: string
  contacts: Prof[]; online: Set<string>; onClose: () => void; onChanged: () => void; onLeft: () => void; onProfile: (id: string) => void
}) {
  const amAdmin = members.some(m => m.user_id === meId && m.role === 'admin')
  const [name, setName] = useState(conv.name)
  const [pick, setPick] = useState<string[]>([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const inGroup = new Set(members.map(m => m.user_id))
  const addable = contacts.filter(c => !inGroup.has(c.id))

  async function run(p: PromiseLike<{ error: { message: string } | null }>, ok?: () => void) {
    setBusy(true); setErr('')
    const { error } = await p
    setBusy(false)
    if (error) return setErr('That did not work. Check your connection and try again.')
    ok?.(); onChanged()
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet left" role="dialog" aria-modal="true" aria-label="Group info" onClick={e => e.stopPropagation()}>
        <button className="icon close" aria-label="Close" onClick={onClose}>✕</button>
        <div className="bigav grp" aria-hidden>{conv.name.slice(0, 1).toUpperCase()}</div>
        {amAdmin ? (
          <form className="findbox" onSubmit={e => { e.preventDefault(); run(supabase.rpc('rename_group', { conv: conv.id, gname: name })) }}>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={60} aria-label="Group name" />
            <button className="save" disabled={busy || !name.trim() || name.trim() === conv.name}>Rename</button>
          </form>
        ) : <h2>{conv.name}</h2>}
        <p className="hint">Group · {members.length} members</p>

        <h3>Members</h3>
        <ul className="tlist">
          {members.map(m => {
            const p = profs[m.user_id]
            return (
              <li key={m.user_id}>
                <button className="trow" onClick={() => onProfile(m.user_id)}>
                  <Avatar name={p?.display_name ?? '?'} url={p?.avatar_url} online={online.has(m.user_id)} />
                  <span className="grow"><b>{m.user_id === meId ? 'You' : p?.display_name ?? 'Member'}{m.role === 'admin' && <span className="tag">admin</span>}</b><small>{p ? '@' + p.username : ''}</small></span>
                </button>
                {amAdmin && m.user_id !== meId && <button className="ghost" disabled={busy} onClick={() => confirm(`Remove ${p?.display_name ?? 'this member'} from the group?`) && run(supabase.rpc('group_remove_member', { conv: conv.id, uid: m.user_id }))}>Remove</button>}
              </li>)
          })}
        </ul>

        {amAdmin && addable.length > 0 && (
          <>
            <h3>Add people</h3>
            <ul className="tlist">
              {addable.map(c => (
                <li key={c.id}><label className="trow">
                  <input type="checkbox" checked={pick.includes(c.id)} onChange={e => setPick(p => e.target.checked ? [...p, c.id] : p.filter(x => x !== c.id))} />
                  <Avatar name={c.display_name} url={c.avatar_url} /><span className="grow"><b>{c.display_name}</b><small>@{c.username}</small></span>
                </label></li>))}
            </ul>
            <button className="save" disabled={busy || pick.length === 0} onClick={() => run(supabase.rpc('group_add_members', { conv: conv.id, member_ids: pick }), () => setPick([]))}>Add {pick.length || ''} selected</button>
          </>)}
        {err && <p role="alert" className="err">{err}</p>}
        <button className="save danger" disabled={busy} onClick={() => confirm('Leave this group? You will stop receiving its messages.') && run(supabase.rpc('leave_group', { conv: conv.id }), onLeft)}>Leave group</button>
      </div>
    </div>)
}
