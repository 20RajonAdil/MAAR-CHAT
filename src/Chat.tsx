import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import Call from './Call'

export type Profile = { id: string; numeric_id: number; display_name: string }
type Msg = { id: string; sender_id: string; body: string | null; edited_at: string | null; deleted_at: string | null; created_at: string; conversation_id: string }

const dayLabel = (s: string) => {
  const d = new Date(s), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1)
  if (d.toDateString() === t.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })
}
const time = (s: string) => new Date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const Avatar = ({ name, online }: { name: string; online?: boolean }) => (
  <span className="av" aria-hidden>{name.slice(0, 1).toUpperCase()}{online && <i className="dot" />}</span>)

export default function Chat({ me }: { me: Profile }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [online, setOnline] = useState<Set<string>>(new Set([me.id]))
  const [room, setRoom] = useState('')
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [menu, setMenu] = useState<string | null>(null)
  const [view, setView] = useState<'chat' | 'side'>('chat')
  const [err, setErr] = useState('')
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const subs: ReturnType<typeof supabase.channel>[] = []
    ;(async () => {
      const { data: c } = await supabase.from('conversations').select('id').eq('kind', 'shared').limit(1).single()
      if (!c) return setErr('Shared room not found.')
      setRoom(c.id)
      const [{ data: m }, { data: p }] = await Promise.all([
        supabase.from('messages').select('*').eq('conversation_id', c.id).order('created_at', { ascending: false }).limit(100),
        supabase.from('profiles').select('id, display_name'),
      ])
      setMsgs((m ?? []).reverse())
      setNames(Object.fromEntries((p ?? []).map(x => [x.id, x.display_name])))
      const ch = supabase.channel('room-' + c.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${c.id}` },
          async ({ new: n }) => {
            const m = n as Msg
            setMsgs(cur => cur.some(x => x.id === m.id) ? cur : [...cur, m])
            const { data } = await supabase.from('profiles').select('id, display_name').eq('id', m.sender_id).single()
            if (data) setNames(cur => ({ ...cur, [data.id]: data.display_name }))
          })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${c.id}` },
          ({ new: n }) => setMsgs(cur => cur.map(x => x.id === (n as Msg).id ? (n as Msg) : x)))
        .subscribe()
      const pr = supabase.channel('online', { config: { presence: { key: me.id } } })
      pr.on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(pr.presenceState()))))
        .subscribe(s => { if (s === 'SUBSCRIBED') pr.track({ name: me.display_name }) })
      subs.push(ch, pr)
    })()
    return () => subs.forEach(s => supabase.removeChannel(s))
  }, [])

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs.length, view])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || !room) return
    setText(''); setErr('')
    const { error } = await supabase.from('messages').insert({ conversation_id: room, sender_id: me.id, body })
    if (error) { setErr('Message not sent. Try again.'); setText(body) }
  }
  async function saveEdit(id: string) {
    const body = draft.trim()
    if (!body) return
    const { error } = await supabase.from('messages').update({ body }).eq('id', id)
    if (error) setErr('Edit failed. Try again.'); else setEditing(null)
  }
  async function remove(id: string) {
    setMenu(null)
    if (!confirm('Delete this message for everyone? This cannot be undone.')) return
    const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (error) setErr('Delete failed. Try again.')
  }

  const last = [...msgs].reverse().find(m => !m.deleted_at)
  const members = Object.entries(names).sort((a, b) => Number(online.has(b[0])) - Number(online.has(a[0])) || a[1].localeCompare(b[1]))
  const open = (m: Msg) => { setMenu(null); setEditing(m.id); setDraft(m.body ?? '') }

  return (
    <div className="app" data-view={view}>
      <aside className="side">
        <div className="sidehead">
          <Avatar name={me.display_name} />
          <div className="grow"><b>{me.display_name}</b><small>ID {me.numeric_id}</small></div>
          <button className="ghost" onClick={() => navigator.clipboard.writeText(String(me.numeric_id))}>Copy ID</button>
        </div>
        <button className="chatitem active" onClick={() => setView('chat')}>
          <img src="/logo.svg" alt="" width={48} height={48} />
          <div className="grow"><b>MAAR Room</b>
            <small>{last ? `${last.sender_id === me.id ? 'You' : names[last.sender_id] ?? 'Member'}: ${last.body}` : 'No messages yet'}</small></div>
          {last && <time>{time(last.created_at)}</time>}
        </button>
        <h2>Members · {online.size} online</h2>
        <ul className="members">
          {members.map(([id, n]) => (
            <li key={id}><Avatar name={n} online={online.has(id)} /><span>{n}{id === me.id && ' (you)'}</span>
              <small>{online.has(id) ? 'online' : 'offline'}</small></li>))}
        </ul>
        <footer className="credit">MAAR Chat — Created and Developed by Md Adil Rajon</footer>
      </aside>

      <section className="main">
        <header className="mainhead">
          <button className="icon back" aria-label="Back to chats and members" onClick={() => setView('side')}>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <img src="/logo.svg" alt="" width={40} height={40} />
          <div className="grow"><b>MAAR Room</b><small>{online.size} online</small></div>
          <Call me={me} />
        </header>

        <ul className="list" aria-live="polite">
          {msgs.map((m, i) => {
            const prev = msgs[i - 1], mine = m.sender_id === me.id
            const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()
            const first = newDay || prev.sender_id !== m.sender_id || +new Date(m.created_at) - +new Date(prev.created_at) > 5 * 60000
            return (
              <li key={m.id} className="item">
                {newDay && <div className="day"><span>{dayLabel(m.created_at)}</span></div>}
                <div className={`row ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''}`}>
                  <div className="bubble">
                    {!mine && first && <b className="who">{names[m.sender_id] ?? 'Member'}</b>}
                    {m.deleted_at ? <i className="gone">🚫 This message was deleted</i>
                      : editing === m.id ? (
                        <form className="edit" onSubmit={e => { e.preventDefault(); saveEdit(m.id) }} onKeyDown={e => e.key === 'Escape' && setEditing(null)}>
                          <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} aria-label="Edit message" maxLength={4000} />
                          <button>Save</button><button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
                        </form>
                      ) : <span className="txt">{m.body}</span>}
                    {editing !== m.id && <span className="stamp">{m.edited_at && !m.deleted_at && 'edited '}{time(m.created_at)}</span>}
                    {!m.deleted_at && editing !== m.id && (
                      <button className="chev" aria-label="Message options" aria-expanded={menu === m.id} onClick={() => setMenu(menu === m.id ? null : m.id)}>⌄</button>)}
                    {menu === m.id && (<>
                      <div className="scrim" onClick={() => setMenu(null)} />
                      <div className="menu" role="menu">
                        <button role="menuitem" onClick={() => { navigator.clipboard.writeText(m.body ?? ''); setMenu(null) }}>Copy</button>
                        {mine && <button role="menuitem" onClick={() => open(m)}>Edit</button>}
                        {mine && <button role="menuitem" className="danger" onClick={() => remove(m.id)}>Delete for everyone</button>}
                      </div></>)}
                  </div>
                </div>
              </li>)
          })}
          {msgs.length === 0 && <li className="empty">No messages yet. Say hello to the room.</li>}
          <div ref={bottom} />
        </ul>

        {err && <p role="alert" className="toast">{err}</p>}
        <form className="composer" onSubmit={send}>
          <input value={text} onChange={e => setText(e.target.value)} placeholder="Type a message" aria-label="Message" maxLength={4000} enterKeyHint="send" />
          <button className="sendbtn" disabled={!text.trim()} aria-label="Send message">
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 20l18-8L3 4v6l11 2-11 2z" fill="currentColor" /></svg>
          </button>
        </form>
      </section>
    </div>
  )
}
