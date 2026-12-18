import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import Call from './Call'
import { Avatar, Prof, ProfileSheet } from './Profile'
import { answeredCall, initPush, isNativeApp } from './push'
import { deviceId, deviceLabel } from './device'
import { Att, AttView, MAX_BYTES, isAudio, isImg, isVid, uploadFile } from './Attachments'
import Recorder from './Recorder'

export type Profile = { id: string; numeric_id: number; display_name: string; username: string; is_admin: boolean }
type Conv = { id: string; kind: 'shared' | 'private'; other?: string }
type Msg = { id: string; sender_id: string; body: string | null; edited_at: string | null; deleted_at: string | null; created_at: string; conversation_id: string }

const dayLabel = (s: string) => {
  const d = new Date(s), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1)
  if (d.toDateString() === t.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })
}
const time = (s: string) => new Date(s).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
function Ticks({ state }: { state: 'sent' | 'delivered' | 'read' }) {
  const label = state === 'read' ? 'Read' : state === 'delivered' ? 'Delivered' : 'Sent'
  return (
    <svg className={`ticks ${state}`} viewBox="0 0 19 12" width="17" height="11" role="img" aria-label={label}>
      <path d="M1.5 6.5l3.5 3.5L12 2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      {state !== 'sent' && <path d="M7 9.2l1 .9L16.5 2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>)
}
function Dots({ big }: { big?: boolean }) { return <span className={`dots ${big ? 'big' : ''}`} aria-hidden><i /><i /><i /></span> }

export default function Chat({ me, onSignOut }: { me: Profile; onSignOut: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [online, setOnline] = useState<Set<string>>(new Set([me.id]))
  const [convs, setConvs] = useState<Conv[]>([])
  const [active, setActive] = useState('')
  const [nums, setNums] = useState<Record<string, number>>({})
  const [seen, setSeen] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem('maar_seen') || '{}') } catch { return {} } })
  const [idInput, setIdInput] = useState('')
  const [startErr, setStartErr] = useState('')
  const [profs, setProfs] = useState<Record<string, Prof>>({})
  const [sheet, setSheet] = useState<string | null>(null)
  const [atts, setAtts] = useState<Att[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [uploads, setUploads] = useState<{ id: string; name: string; pct: number }[]>([])
  const [incoming, setIncoming] = useState<{ id: string; conversation_id: string; caller_id: string; video: boolean } | null>(null)
  const [joinReq, setJoinReq] = useState<{ conv: string; video: boolean; n: number } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [menu, setMenu] = useState<string | null>(null)
  const [view, setView] = useState<'chat' | 'side'>('side')
  const [err, setErr] = useState('')
  const [tab, setTab] = useState<'people' | 'chats'>('people')
  const [notice, setNotice] = useState('')
  const bottom = useRef<HTMLDivElement>(null)
  const [receipts, setReceipts] = useState<Record<string, Record<string, boolean>>>({}) // message -> person -> has read it
  const [typing, setTyping] = useState<Record<string, Record<string, number>>>({}) // conversation -> person -> typing until
  const typingCh = useRef<Record<string, ReturnType<typeof supabase.channel>>>({})
  const lastTyping = useRef(0)

  async function loadConvs() {
    const [{ data: cs }, { data: mem }, { data: p }] = await Promise.all([
      supabase.from('conversations').select('id, kind'),
      supabase.from('conversation_members').select('conversation_id, user_id'),
      supabase.from('profiles').select('id, display_name, numeric_id, username, is_admin, avatar_url, about, location, created_at'),
    ])
    setProfs(Object.fromEntries((p ?? []).map(x => [x.id, x as Prof])))
    setNames(Object.fromEntries((p ?? []).map(x => [x.id, x.display_name])))
    setNums(Object.fromEntries((p ?? []).map(x => [x.id, x.numeric_id])))
    const list: Conv[] = (cs ?? []).map(c => ({ id: c.id, kind: c.kind, other: (mem ?? []).find(x => x.conversation_id === c.id && x.user_id !== me.id)?.user_id }))
    setConvs(list)
    return list
  }

  useEffect(() => {
    const subs: ReturnType<typeof supabase.channel>[] = []
    ;(async () => {
      const list = await loadConvs()
      const shared = list.find(c => c.kind === 'shared')
      if (!shared) return setErr('Shared room not found.')
      setActive(shared.id)
      pickUpCall()
      const { data: m } = await supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(500)
      setMsgs((m ?? []).reverse())
      const { data: rc } = await supabase.from('message_receipts').select('message_id, user_id, read_at').limit(10000)
      setReceipts(Object.fromEntries((rc ?? []).reduce((mm, r) => { const o = mm.get(r.message_id) ?? {}; o[r.user_id] = !!r.read_at; return mm.set(r.message_id, o) }, new Map<string, Record<string, boolean>>())))
      const { data: at } = await supabase.from('attachments').select('*').order('created_at', { ascending: false }).limit(500)
      setAtts(((at ?? []) as Att[]).reverse())
      const ch = supabase.channel('msgs-' + me.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
          async ({ new: n }) => {
            const m = n as Msg
            setMsgs(cur => cur.some(x => x.id === m.id) ? cur : [...cur, m])
            setTyping(cur => cur[m.conversation_id]?.[m.sender_id] ? { ...cur, [m.conversation_id]: { ...cur[m.conversation_id], [m.sender_id]: 0 } } : cur)
            if (!names[m.sender_id]) loadConvs()
          })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' },
          ({ new: n }) => setMsgs(cur => cur.map(x => x.id === (n as Msg).id ? (n as Msg) : x)))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${me.id}` },
          () => loadConvs())
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'attachments' },
          ({ new: n }) => setAtts(cur => cur.some(x => x.id === (n as Att).id) ? cur : [...cur, n as Att]))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, ({ new: n }) => {
          const x = n as Prof
          setProfs(cur => ({ ...cur, [x.id]: x })); setNames(cur => ({ ...cur, [x.id]: x.display_name }))
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_events' }, ({ new: n }) => {
          const c = n as { id: string; conversation_id: string; caller_id: string; video: boolean }
          if (c.caller_id !== me.id) setIncoming(c)
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'message_receipts' }, ({ new: n }) => {
          const r = n as { message_id: string; user_id: string; read_at: string | null }
          if (!r.message_id) return
          setReceipts(cur => ({ ...cur, [r.message_id]: { ...(cur[r.message_id] ?? {}), [r.user_id]: !!r.read_at } }))
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'profiles' }, ({ new: n }) => {
          const x = n as Prof // a new member joined: show them in People right away
          setProfs(cur => ({ ...cur, [x.id]: x })); setNames(cur => ({ ...cur, [x.id]: x.display_name })); setNums(cur => ({ ...cur, [x.id]: x.numeric_id }))
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'profiles' }, ({ old }) => {
          const id = (old as { id?: string }).id
          if (!id) return
          if (id === me.id) return onSignOut() // the admin removed this account
          const drop = <T,>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== id))
          setProfs(drop); setNames(drop); setNums(drop); loadConvs()
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'login_devices', filter: `user_id=eq.${me.id}` }, ({ new: n }) => {
          const d = n as { device_id: string; label: string }
          if (d.device_id !== deviceId()) setNotice(`New sign-in to your account on ${d.label}. If this wasn't you, change your password in your profile.`)
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_events' }, ({ new: n }) => {
          const c = n as { id: string; ended_at: string | null }
          if (c.ended_at) setIncoming(cur => (cur && cur.id === c.id ? null : cur)) // caller hung up
        })
        .subscribe()
      const pr = supabase.channel('online', { config: { presence: { key: me.id } } })
      pr.on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(pr.presenceState()))))
        .subscribe(s => { if (s === 'SUBSCRIBED') pr.track({ name: me.display_name }) })
      subs.push(ch, pr)
    })()
    return () => subs.forEach(s => supabase.removeChannel(s))
  }, [])

  async function pickUpCall() { // the user tapped Answer on the native call screen
    const a = await answeredCall()
    if (a) { setActive(a.conversation_id); setView('chat'); setJoinReq({ conv: a.conversation_id, video: a.video, n: Date.now() }) }
  }
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') pickUpCall() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => { initPush(id => { setActive(id); setView('chat') }, setErr) }, [])

  useEffect(() => { // ring while an incoming call screen is showing
    if (!incoming) return
    let stop = false
    const ac = new AudioContext()
    const beep = () => {
      if (stop) return
      const o = ac.createOscillator(), g = ac.createGain()
      o.frequency.value = 480; g.gain.value = 0.18; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.6)
      navigator.vibrate?.([500, 300, 500])
    }
    beep(); const iv = setInterval(beep, 2000); const to = setTimeout(() => setIncoming(null), 45000)
    return () => { stop = true; clearInterval(iv); clearTimeout(to); ac.close().catch(() => {}) }
  }, [incoming?.id])

  useEffect(() => { // tell the person when this is a device they have not signed in on before
    supabase.rpc('note_device', { did: deviceId(), lbl: deviceLabel() }).then(({ data }) => {
      if (data === true) setNotice(`You signed in on a new device (${deviceLabel()}). If this wasn't you, change your password in your profile.`)
    })
  }, [])

  useEffect(() => { supabase.rpc('mark_delivered') }, [msgs.length]) // my app has received everything sent to me

  useEffect(() => { // read = the chat is open on screen
    const mark = () => {
      const visible = document.visibilityState === 'visible' && (view === 'chat' || window.innerWidth >= 800)
      if (active && visible) supabase.rpc('mark_read', { conv: active })
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [active, view, msgs.length])

  useEffect(() => { // one small "typing" channel per conversation (the conversation id is the secret)
    for (const c of convs) {
      if (typingCh.current[c.id]) continue
      typingCh.current[c.id] = supabase.channel('typing:' + c.id)
        .on('broadcast', { event: 'typing' }, ({ payload }) => {
          const uid = String(payload?.uid ?? '')
          if (!uid || uid === me.id) return
          setTyping(cur => ({ ...cur, [c.id]: { ...(cur[c.id] ?? {}), [uid]: Date.now() + 4000 } }))
          setTimeout(() => setTyping(cur => ({ ...cur })), 4100) // re-render so the indicator disappears
        }).subscribe()
    }
  }, [convs.length])
  useEffect(() => () => { Object.values(typingCh.current).forEach(ch => supabase.removeChannel(ch)); typingCh.current = {} }, [])

  function iAmTyping() {
    if (!active || Date.now() - lastTyping.current < 2500) return
    lastTyping.current = Date.now()
    typingCh.current[active]?.send({ type: 'broadcast', event: 'typing', payload: { uid: me.id } })
  }

  useEffect(() => { // the open chat vanished (for example, the other member was deleted): go back to the shared room
    if (convs.length && !convs.some(c => c.id === active)) { const s = convs.find(c => c.kind === 'shared'); if (s) setActive(s.id) }
  }, [convs])

  useEffect(() => { // mark the open chat as read, and start unknown chats at "read"
    const next = { ...seen }; let changed = false
    const now = new Date().toISOString()
    for (const c of convs) if (c.id === active || !next[c.id]) { next[c.id] = now; changed = true }
    if (changed) { setSeen(next); localStorage.setItem('maar_seen', JSON.stringify(next)) }
  }, [active, convs.length, msgs.length, view])

  useEffect(() => { // signed links for image/video previews
    const need = atts.filter(a => !urls[a.id] && (isImg(a.mime) || isVid(a.mime) || isAudio(a.mime)))
    if (!need.length) return
    supabase.storage.from('attachments').createSignedUrls(need.map(a => a.path), 3600).then(({ data }) => {
      if (!data) return
      setUrls(cur => { const n = { ...cur }; data.forEach((d, i) => { if (d.signedUrl) n[need[i].id] = d.signedUrl }); return n })
    })
  }, [atts.length])

  async function sendFiles(files: ArrayLike<File> | null, duration?: number) {
    if (!files || !active) return
    setErr('')
    const caption = text.trim(); let first = true
    for (const f of Array.from(files)) {
      if (f.size > MAX_BYTES) { setErr(`${f.name} is larger than 50 MB.`); continue }
      const id = crypto.randomUUID()
      const path = `${active}/${id}${f.name.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? ''}`
      setUploads(u => [...u, { id, name: f.name, pct: 0 }])
      try {
        await uploadFile(path, f, pct => setUploads(u => u.map(x => x.id === id ? { ...x, pct } : x)))
        const { data: msg, error: e1 } = await supabase.from('messages').insert({ conversation_id: active, sender_id: me.id, body: first && caption ? caption : null }).select('id').single()
        if (e1 || !msg) throw e1
        const { error: e2 } = await supabase.from('attachments').insert({ message_id: msg.id, conversation_id: active, path, file_name: f.name, mime: f.type || 'application/octet-stream', size: f.size, ...(duration ? { duration_ms: Math.round(duration) } : {}) })
        if (e2) { await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', msg.id); throw e2 }
        if (first && caption) setText('')
        first = false
      } catch { setErr(`Could not send ${f.name}. Try again.`) }
      setUploads(u => u.filter(x => x.id !== id))
    }
  }

  async function startChat(numeric: number) {
    setStartErr('')
    const { data, error } = await supabase.rpc('open_private_chat', { other_numeric_id: numeric })
    if (error || !data) {
      const t = error?.message ?? ''
      return setStartErr(t.includes('not found') ? 'No member has that ID.' : t.includes('yourself') ? 'That is your own ID.' : 'Could not open the chat. Try again.')
    }
    await loadConvs(); setActive(data as string); setView('chat'); setIdInput('')
  }

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs.length, view, active])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || !active) return
    setText(''); setErr('')
    const { error } = await supabase.from('messages').insert({ conversation_id: active, sender_id: me.id, body })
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
    const files = atts.filter(a => a.message_id === id)
    if (files.length) {
      await supabase.storage.from('attachments').remove(files.map(a => a.path))
      await supabase.from('attachments').delete().in('id', files.map(a => a.id))
      setAtts(cur => cur.filter(a => a.message_id !== id))
    }
    const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    if (error) setErr('Delete failed. Try again.')
  }

  const myName = names[me.id] ?? me.display_name
  const activeConv = convs.find(c => c.id === active)
  const isShared = activeConv?.kind !== 'private'
  const title = isShared ? 'MAAR Room' : names[activeConv?.other ?? ''] ?? 'Member'
  const sub = isShared ? `${online.size} online` : `${profs[activeConv?.other ?? '']?.username ? '@' + profs[activeConv?.other ?? ''].username + ' · ' : ''}${online.has(activeConv?.other ?? '') ? 'online' : 'offline'}`
  const typers = (convId: string) => Object.entries(typing[convId] ?? {}).filter(([, until]) => until > Date.now()).map(([uid]) => uid)
  const typingText = (c: Conv | undefined) => {
    if (!c) return ''
    const t = typers(c.id)
    if (!t.length) return ''
    return c.kind === 'private' ? 'typing' : t.length === 1 ? `${names[t[0]] ?? 'Someone'} is typing` : `${t.length} people are typing`
  }
  const tickOf = (m: Msg): 'sent' | 'delivered' | 'read' => {
    const conv = convs.find(c => c.id === m.conversation_id)
    const need = conv?.kind === 'private' ? 1 : Object.values(profs).filter(x => x.id !== m.sender_id && x.created_at <= m.created_at).length
    const r = Object.values(receipts[m.id] ?? {})
    if (need > 0 && r.filter(Boolean).length >= need) return 'read'
    if (need > 0 && r.length >= need) return 'delivered'
    return 'sent'
  }
  const activeTyping = typingText(activeConv)
  const shown = msgs.filter(m => m.conversation_id === active)
  const lastOf = (id: string) => [...msgs].reverse().find(m => m.conversation_id === id && !m.deleted_at)
  const unread = (id: string) => msgs.filter(m => m.conversation_id === id && m.sender_id !== me.id && !m.deleted_at && m.created_at > (seen[id] ?? '9')).length
  const ordered = [...convs].sort((a, b) => (a.kind === 'shared' ? -1 : b.kind === 'shared' ? 1 : (lastOf(b.id)?.created_at ?? '').localeCompare(lastOf(a.id)?.created_at ?? '')))
  const people = Object.values(profs).filter(x => x.id !== me.id).sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || a.display_name.localeCompare(b.display_name))
  const sharedConv = convs.find(c => c.kind === 'shared')
  const totalUnread = convs.filter(c => c.id !== active || view === 'side').reduce((n, c) => n + unread(c.id), 0)
  const open = (m: Msg) => { setMenu(null); setEditing(m.id); setDraft(m.body ?? '') }

  return (
    <div className="app" data-view={view}>
      <aside className="side">
        <div className="sidehead">
          <button className="avbtn" onClick={() => setSheet(me.id)} aria-label="Open my profile"><Avatar name={myName} url={profs[me.id]?.avatar_url} /></button>
          <div className="grow"><b>{myName}</b><small>@{me.username} · ID {me.numeric_id}</small></div>
          <button className="ghost" onClick={() => navigator.clipboard.writeText(String(me.numeric_id))}>Copy ID</button>
        </div>
        <form className="findid" onSubmit={e => {
          e.preventDefault()
          const raw = idInput.trim(), q = raw.replace(/^@/, '').toLowerCase()
          if (!raw.startsWith('@') && /^\d+$/.test(q)) return startChat(Number(q))
          const hit = Object.values(profs).find(x => x.username === q)
          if (hit) startChat(hit.numeric_id); else setStartErr('No member has that username or ID.')
        }}>
          <input value={idInput} onChange={e => setIdInput(e.target.value)} placeholder="Find by @username or ID" aria-label="Username or member ID" autoCapitalize="none" />
          <button className="ghost" disabled={!idInput.trim()}>Chat</button>
        </form>
        {startErr && <p role="alert" className="err pad">{startErr}</p>}
        <div className="tabs2" role="group" aria-label="Sidebar view">
          <button aria-pressed={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>People · {people.length + 1}</button>
          <button aria-pressed={tab === 'chats'} className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}>Chats{totalUnread > 0 && <span className="badge" aria-label={`${totalUnread} unread`}>{totalUnread}</span>}</button>
        </div>
        {tab === 'people' ? (
          <ul className="people">
            <li><div className="prow"><button className="pmain" onClick={() => { if (sharedConv) { setActive(sharedConv.id); setView('chat') } }}>
              <img src="/logo.svg" alt="" width={48} height={48} style={{ borderRadius: '50%' }} />
              <div className="grow"><b>MAAR Room</b>{sharedConv && typers(sharedConv.id).length ? <small className="typing">{typingText(sharedConv)}<Dots /></small> : <small>Group chat · {online.size} online</small>}</div></button></div></li>
            {people.map(p => (
              <li key={p.id}><div className="prow">
                <button className="pmain" onClick={() => startChat(p.numeric_id)} aria-label={`Chat with ${p.display_name}, @${p.username}, ${online.has(p.id) ? 'online' : 'offline'}`}>
                  <Avatar name={p.display_name} url={p.avatar_url} online={online.has(p.id)} />
                  <div className="grow"><b>{p.display_name}{p.is_admin && <span className="tag">admin</span>}</b>{(() => { const pc = convs.find(c => c.kind === 'private' && c.other === p.id); return pc && typers(pc.id).length ? <small className="typing">typing<Dots /></small> : <small>@{p.username} · {online.has(p.id) ? 'online' : 'offline'}</small> })()}</div>
                </button>
                <button className="icon info" onClick={() => setSheet(p.id)} aria-label={`View ${p.display_name}'s profile`}>ⓘ</button>
              </div></li>))}
            {people.length === 0 && <li className="empty2">No one else has joined yet.</li>}
          </ul>
        ) : (
          <ul className="chats">
          {ordered.map(c => {
            const l = lastOf(c.id), n = unread(c.id), nm = c.kind === 'shared' ? 'MAAR Room' : names[c.other ?? ''] ?? 'Member'
            return (
              <li key={c.id}><button className={`chatitem ${c.id === active ? 'active' : ''}`} onClick={() => { setActive(c.id); setView('chat') }}>
                {c.kind === 'shared' ? <img src="/logo.svg" alt="" width={48} height={48} /> : <Avatar name={nm} url={profs[c.other ?? '']?.avatar_url} online={online.has(c.other ?? '')} />}
                <div className="grow"><b>{nm}</b>{typers(c.id).length ? <small className="typing">{typingText(c)}<Dots /></small> : <small>{l ? `${l.sender_id === me.id ? 'You: ' : c.kind === 'shared' ? (names[l.sender_id] ?? 'Member') + ': ' : ''}${l.body ?? (atts.some(x => x.message_id === l.id && isAudio(x.mime)) ? '🎤 Voice message' : '📎 File')}` : 'No messages yet'}</small>}</div>
                <div className="meta2">{l && <time>{time(l.created_at)}</time>}{n > 0 && c.id !== active && <span className="badge" aria-label={`${n} unread`}>{n}</span>}</div>
              </button></li>)
          })}
        </ul>
        )}
        <footer className="credit">{!isNativeApp && <a className="dl" href="https://github.com/20RajonAdil/MAAR-CHAT/releases/latest/download/maar-chat.apk">Download the Android app</a>}<div>MAAR Chat — Created and Developed by Md Adil Rajon</div></footer>
      </aside>

      <section className="main">
        <header className="mainhead">
          <button className="icon back" aria-label="Back to chats and members" onClick={() => setView('side')}>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button className="headbtn" onClick={() => !isShared && activeConv?.other && setSheet(activeConv.other)} aria-label={isShared ? title : `View ${title}'s profile`}>
            {isShared ? <img src="/logo.svg" alt="" width={40} height={40} /> : <Avatar name={title} url={profs[activeConv?.other ?? '']?.avatar_url} online={online.has(activeConv?.other ?? '')} />}
            <div className="grow"><b>{title}</b>{activeTyping ? <small className="typing">{activeTyping}<Dots /></small> : <small>{sub}</small>}</div>
          </button>
          {active && <Call key={active} me={me} convId={active} profs={profs} title={title} autoJoin={joinReq && joinReq.conv === active ? joinReq : null} />}
        </header>

        <ul className="list" aria-live="polite">
          {shown.map((m, i) => {
            const prev = shown[i - 1], mine = m.sender_id === me.id
            const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()
            const first = newDay || prev.sender_id !== m.sender_id || +new Date(m.created_at) - +new Date(prev.created_at) > 5 * 60000
            return (
              <li key={m.id} className="item">
                {newDay && <div className="day"><span>{dayLabel(m.created_at)}</span></div>}
                <div className={`row ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''}`}>
                  <div className="bubble">
                    {!mine && first && isShared && <button className="who" onClick={() => setSheet(m.sender_id)}>{names[m.sender_id] ?? 'Member'}</button>}
                    {!m.deleted_at && atts.filter(a => a.message_id === m.id).map(a => <AttView key={a.id} a={a} url={urls[a.id]} />)}
                    {m.deleted_at ? <i className="gone">🚫 This message was deleted</i>
                      : editing === m.id ? (
                        <form className="edit" onSubmit={e => { e.preventDefault(); saveEdit(m.id) }} onKeyDown={e => e.key === 'Escape' && setEditing(null)}>
                          <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} aria-label="Edit message" maxLength={4000} />
                          <button>Save</button><button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
                        </form>
                      ) : <span className="txt">{m.body}</span>}
                    {editing !== m.id && <span className="stamp">{m.edited_at && !m.deleted_at && 'edited '}{time(m.created_at)}{mine && !m.deleted_at && <Ticks state={tickOf(m)} />}</span>}
                    {!m.deleted_at && editing !== m.id && (
                      <button className="chev" aria-label="Message options" aria-expanded={menu === m.id} onClick={() => setMenu(menu === m.id ? null : m.id)}>⌄</button>)}
                    {menu === m.id && (<>
                      <div className="scrim" onClick={() => setMenu(null)} />
                      <div className="menu" role="menu">
                        {m.body && <button role="menuitem" onClick={() => { navigator.clipboard.writeText(m.body ?? ''); setMenu(null) }}>Copy</button>}
                        {mine && (m.body || !atts.some(x => x.message_id === m.id)) && <button role="menuitem" onClick={() => open(m)}>Edit</button>}
                        {mine && <button role="menuitem" className="danger" onClick={() => remove(m.id)}>Delete for everyone</button>}
                      </div></>)}
                  </div>
                </div>
              </li>)
          })}
          {shown.length === 0 && <li className="empty">No messages yet. Say hello.</li>}
          {typers(active).length > 0 && <li className="item"><div className="row theirs first"><div className="bubble" aria-hidden><Dots big /></div></div></li>}
          <div ref={bottom} />
        </ul>

        {err && <p role="alert" className="toast">{err}</p>}
        {uploads.length > 0 && (
          <ul className="uploads" aria-live="polite">{uploads.map(u => (
            <li key={u.id}><span>{u.name}</span><progress value={u.pct} max={100} aria-label={`Uploading ${u.name}`} /><small>{u.pct}%</small></li>))}</ul>)}
        <form className="composer" onSubmit={send}>
          <button type="button" className="icon" aria-label="Attach file" onClick={() => fileRef.current?.click()}>
            <svg viewBox="0 0 24 24" width="24" height="24"><path d="M16.5 6v9.5a4.5 4.5 0 01-9 0V5a3 3 0 016 0v9.5a1.5 1.5 0 01-3 0V6h-1.5v8.5a3 3 0 006 0V5a4.5 4.5 0 00-9 0v10.5a6 6 0 0012 0V6z" fill="currentColor" /></svg></button>
          <input ref={fileRef} type="file" multiple hidden onChange={e => { sendFiles(e.target.files); e.target.value = '' }} />
          <input value={text} onChange={e => { setText(e.target.value); if (e.target.value) iAmTyping() }} placeholder="Type a message" aria-label="Message" maxLength={4000} enterKeyHint="send" />
          {text.trim() ? (
            <button className="sendbtn" aria-label="Send message">
              <svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 20l18-8L3 4v6l11 2-11 2z" fill="currentColor" /></svg>
            </button>
          ) : <Recorder onSend={(f, ms) => sendFiles([f], ms)} onError={setErr} />}
        </form>
      </section>
      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button className="ghost" onClick={() => setNotice('')}>Dismiss</button>
        </div>)}
      {sheet && profs[sheet] && (
        <ProfileSheet key={sheet} p={profs[sheet]} isMe={sheet === me.id} meAdmin={me.is_admin} onSignOut={onSignOut}
          onDeleted={id => { setSheet(null); setProfs(cur => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id))); loadConvs() }} online={online.has(sheet)} onClose={() => setSheet(null)}
          onMessage={() => { const n = profs[sheet].numeric_id; setSheet(null); startChat(n) }}
          onSaved={x => { setProfs(cur => ({ ...cur, [x.id]: x })); setNames(cur => ({ ...cur, [x.id]: x.display_name })) }} />)}
      {incoming && (
        <div className="incoming" role="alertdialog" aria-label="Incoming call">
          <p className="inapp">MAAR Chat {incoming.video ? 'video' : 'audio'} call</p>
          <div className="inrings"><div className="bigav">{profs[incoming.caller_id]?.avatar_url ? <img src={profs[incoming.caller_id].avatar_url!} alt="" /> : <span aria-hidden>{(names[incoming.caller_id] ?? '?').slice(0, 1).toUpperCase()}</span>}</div></div>
          <h2>{names[incoming.caller_id] ?? 'Someone'}</h2>
          <p className="insub">{convs.find(c => c.id === incoming.conversation_id)?.kind === 'shared' ? 'MAAR Room · ' : ''}is calling you…</p>
          <div className="inacts">
            <div><button className="decline" aria-label="Decline call" onClick={() => setIncoming(null)}>✕</button><span>Decline</span></div>
            <div><button className="answer" aria-label="Answer call" onClick={() => { setActive(incoming.conversation_id); setView('chat'); setJoinReq({ conv: incoming.conversation_id, video: incoming.video, n: Date.now() }); setIncoming(null) }}>{incoming.video ? '🎥' : '📞'}</button><span>Answer</span></div>
          </div>
        </div>)}
    </div>
  )
}
