import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import Call from './Call'

export type Profile = { id: string; numeric_id: number; display_name: string }
type Msg = { id: string; sender_id: string; body: string | null; edited_at: string | null; deleted_at: string | null; created_at: string; conversation_id: string }

export default function Chat({ me }: { me: Profile }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [room, setRoom] = useState('')
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [err, setErr] = useState('')
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let ch: ReturnType<typeof supabase.channel> | undefined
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
      ch = supabase.channel('room-' + c.id)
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
    })()
    return () => { if (ch) supabase.removeChannel(ch) }
  }, [])

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs.length])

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
    if (!confirm('Delete this message for everyone? This cannot be undone.')) return
    const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (error) setErr('Delete failed. Try again.')
  }
  const time = (s: string) => new Date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  return (
    <div className="chat">
      <header>
        <img src="/logo.svg" alt="" width={32} height={32} /><strong>MAAR Chat</strong>
        <span className="me">{me.display_name} · ID {me.numeric_id}
          <button className="ghost" onClick={() => navigator.clipboard.writeText(String(me.numeric_id))}>Copy ID</button></span>
      </header>
      <Call me={me} />
      <ul className="list" aria-live="polite">
        {msgs.map(m => {
          const mine = m.sender_id === me.id
          return (
            <li key={m.id} className={mine ? 'msg mine' : 'msg'}>
              <div className="meta"><b>{names[m.sender_id] ?? 'Member'}</b> <time>{time(m.created_at)}</time>{m.edited_at && !m.deleted_at && ' (edited)'}</div>
              {m.deleted_at ? <i className="gone">This message was deleted</i>
                : editing === m.id ? (
                  <form onSubmit={e => { e.preventDefault(); saveEdit(m.id) }} className="edit">
                    <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} aria-label="Edit message" maxLength={4000} />
                    <button>Save</button><button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
                  </form>
                ) : (
                  <p onClick={() => { if (mine) { setEditing(m.id); setDraft(m.body ?? '') } }} title={mine ? 'Click to edit' : undefined}>{m.body}</p>
                )}
              {mine && !m.deleted_at && editing !== m.id && (
                <div className="acts"><button className="ghost" onClick={() => { setEditing(m.id); setDraft(m.body ?? '') }}>Edit</button>
                  <button className="ghost" onClick={() => remove(m.id)}>Delete for everyone</button></div>)}
            </li>)
        })}
        <div ref={bottom} />
      </ul>
      <p role="alert" className="err">{err}</p>
      <form className="bar" onSubmit={send}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Type a message" aria-label="Message" maxLength={4000} />
        <button disabled={!text.trim()}>Send</button>
      </form>
    </div>
  )
}
