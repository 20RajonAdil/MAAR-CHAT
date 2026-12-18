import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import Call from './Call'
import { Avatar, Prof, ProfileSheet } from './Profile'
import { answeredCall, initPush, isNativeApp } from './push'
import { deviceId, deviceLabel } from './device'
import { Att, AttView, MAX_BYTES, isAudio, isImg, isVid, uploadFile } from './Attachments'
import Recorder from './Recorder'
import NewChat from './NewChat'
import GroupSheet from './GroupSheet'

export type Profile = { id: string; numeric_id: number; display_name: string; username: string; is_admin: boolean }
type Conv = { id: string; kind: 'shared' | 'private' | 'group'; name?: string; other?: string }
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
  const [outbox, setOutbox] = useState<Record<string, boolean>>({}) // messages not yet confirmed by the server -> failed?
  const lp = useRef<{ t?: number; x: number; y: number }>({ x: 0, y: 0 })
  const outboxRef = useRef(outbox); outboxRef.current = outbox
  const [view, setView] = useState<'chat' | 'side'>('side')
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [showGroup, setShowGroup] = useState(false)
  const [members, setMembers] = useState<Record<string, { user_id: string; role: string }[]>>({})
  const [contactIds, setContactIds] = useState<string[]>([])
  const [blocked, setBlocked] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const bottom = useRef<HTMLDivElement>(null)
  const [receipts, setReceipts] = useState<Record<string, Record<string, boolean>>>({}) // message -> person -> has read it
  const [typing, setTyping] = useState<Record<string, Record<string, number>>>({}) // conversation -> person -> typing until
  const typingCh = useRef<Record<string, ReturnType<typeof supabase.channel>>>({})
  const lastTyping = useRef(0)

  async function loadConvs() {
    const [{ data: cs }, { data: mem }, { data: p }, { data: ct }, { data: bl }] = await Promise.all([
      supabase.from('conversations').select('id, kind, name'),
      supabase.from('conversation_members').select('conversation_id, user_id, role'),
      supabase.from('profiles').select('id, display_name, numeric_id, username, is_admin, avatar_url, about, location, created_at'),
      supabase.from('contacts').select('contact_id'),
      supabase.from('blocks').select('blocked_id'),
    ])
    setProfs(Object.fromEntries((p ?? []).map(x => [x.id, x as Prof])))
    setNames(Object.fromEntries((p ?? []).map(x => [x.id, x.display_name])))
    setNums(Object.fromEntries((p ?? []).map(x => [x.id, x.numeric_id])))
    setContactIds((ct ?? []).map(x => x.contact_id)); setBlocked((bl ?? []).map(x => x.blocked_id))
    setMembers((mem ?? []).reduce((acc, m) => { (acc[m.conversation_id] ??= []).push({ user_id: m.user_id, role: m.role }); return acc }, {} as Record<string, { user_id: string; role: string }[]>))
    const list: Conv[] = (cs ?? []).filter(c => c.kind !== 'shared').map(c => ({ id: c.id, kind: c.kind, name: c.name ?? undefined, other: (mem ?? []).find(x => x.conversation_id === c.id && x.user_id !== me.id)?.user_id }))
    setConvs(list)
    return list
  }

  useEffect(() => {
    const subs: ReturnType<typeof supabase.channel>[] = []
    ;(async () => {
      await loadConvs()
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
            setMsgs(cur => cur.some(x => x.id === m.id) ? cur.map(x => x.id === m.id ? m : x) : [...cur, m])
            setOutbox(o => { if (!(m.id in o)) return o; const n = { ...o }; delete n[m.id]; return n })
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

  useEffect(() => {
    if (!localStorage.getItem('maar_tip_hold')) { localStorage.setItem('maar_tip_hold', '1'); setNotice('Tip: press and hold a message to copy, edit or delete it.') }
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

  useEffect(() => { // the open chat vanished (left the group, member deleted…): go back to the list
    if (active && !convs.some(c => c.id === active)) { setActive(''); setView('side') }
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
      return setErr(t.includes('not found') ? 'No member has that ID.' : t.includes('yourself') ? 'That is your own ID.' : t.includes('blocked') ? 'You cannot message this person.' : 'Could not open the chat. Try again.')
    }
    await loadConvs(); setActive(data as string); setView('chat'); setIdInput(''); setShowNew(false)
  }

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs.length, view, active])

  async function push(id: string, conv: string, body: string) {
    const { error } = await supabase.from('messages').insert({ id, conversation_id: conv, sender_id: me.id, body })
    if (error && error.code !== '23505') setOutbox(o => ({ ...o, [id]: true })) // could not reach the server: keep it, mark as not sent
    else setOutbox(o => { const n = { ...o }; delete n[id]; return n })
  }
  function retry(id: string) {
    const m = msgs.find(x => x.id === id)
    if (!m) return
    setOutbox(o => ({ ...o, [id]: false })); push(id, m.conversation_id, m.body ?? '')
  }
  const retryRef = useRef(retry); retryRef.current = retry
  useEffect(() => { // the connection came back: resend whatever failed
    const on = () => Object.entries(outboxRef.current).filter(([, failed]) => failed).forEach(([id]) => retryRef.current(id))
    window.addEventListener('online', on)
    return () => window.removeEventListener('online', on)
  }, [])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || !active) return
    setText(''); setErr('')
    const id = crypto.randomUUID()
    setMsgs(cur => [...cur, { id, sender_id: me.id, body, edited_at: null, deleted_at: null, created_at: new Date().toISOString(), conversation_id: active }])
    setOutbox(o => ({ ...o, [id]: false }))
    push(id, active, body)
  }

  // press and hold (or right-click, or the menu key) on a message opens its options, like WhatsApp
  const press = (m: Msg) => (m.deleted_at || editing === m.id) ? {} : {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button > 0) return
      lp.current.x = e.clientX; lp.current.y = e.clientY
      window.clearTimeout(lp.current.t)
      lp.current.t = window.setTimeout(() => { navigator.vibrate?.(15); setMenu(m.id) }, 420)
    },
    onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - lp.current.x, e.clientY - lp.current.y) > 10) window.clearTimeout(lp.current.t) },
    onPointerUp: () => window.clearTimeout(lp.current.t),
    onPointerLeave: () => window.clearTimeout(lp.current.t),
    onPointerCancel: () => window.clearTimeout(lp.current.t),
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); window.clearTimeout(lp.current.t); setMenu(m.id) },
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); setMenu(m.id) } },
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
  const isGroup = activeConv?.kind === 'group'
  const nameOf = (c: Conv) => c.kind === 'group' ? c.name ?? 'Group' : names[c.other ?? ''] ?? 'Member'
  const title = activeConv ? nameOf(activeConv) : ''
  const sub = isGroup ? `${(members[active] ?? []).length} members` : `${profs[activeConv?.other ?? '']?.username ? '@' + profs[activeConv?.other ?? ''].username + ' · ' : ''}${online.has(activeConv?.other ?? '') ? 'online' : 'offline'}`
  const typers = (convId: string) => Object.entries(typing[convId] ?? {}).filter(([, until]) => until > Date.now()).map(([uid]) => uid)
  const typingText = (c: Conv | undefined) => {
    if (!c) return ''
    const t = typers(c.id)
    if (!t.length) return ''
    return c.kind === 'private' ? 'typing' : t.length === 1 ? `${names[t[0]] ?? 'Someone'} is typing` : `${t.length} people are typing`
  }
  const tickOf = (m: Msg): 'sent' | 'delivered' | 'read' => {
    if (m.id in outbox) return 'sent' // still on this phone only
    const conv = convs.find(c => c.id === m.conversation_id)
    const need = conv?.kind === 'private' ? 1 : Math.max(0, (members[m.conversation_id] ?? []).filter(x => x.user_id !== m.sender_id).length)
    const r = Object.values(receipts[m.id] ?? {})
    if (need > 0 && r.filter(Boolean).length >= need) return 'read'
    if (need > 0 && r.length >= need) return 'delivered'
    return 'sent'
  }
  const activeTyping = typingText(activeConv)
  const shown = msgs.filter(m => m.conversation_id === active)
  const lastOf = (id: string) => [...msgs].reverse().find(m => m.conversation_id === id && !m.deleted_at)
  const unread = (id: string) => msgs.filter(m => m.conversation_id === id && m.sender_id !== me.id && !m.deleted_at && m.created_at > (seen[id] ?? '9')).length
  const ordered = [...convs].sort((a, b) => (lastOf(b.id)?.created_at ?? '0').localeCompare(lastOf(a.id)?.created_at ?? '0'))
  const contactProfs = contactIds.map(id => profs[id]).filter(Boolean) as Prof[]
  const toggleBlock = async (id: string) => {
    const isB = blocked.includes(id)
    await supabase.rpc(isB ? 'unblock_user' : 'block_user', { uid: id })
    setBlocked(cur => isB ? cur.filter(x => x !== id) : [...cur, id])
  }
  const createGroup = async (gname: string, ids: string[]) => {
    const { data, error } = await supabase.rpc('create_group', { gname, member_ids: ids })
    if (error || !data) return 'Could not create the group. Check the name and try again.'
    await loadConvs(); setActive(data as string); setView('chat'); setShowNew(false)
    return null
  }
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
        <div className="sidetools">
          <input className="chatsearch" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search your chats" aria-label="Search your chats" />
        </div>
        <ul className="chats">
          {ordered.filter(c => !filter.trim() || nameOf(c).toLowerCase().includes(filter.trim().toLowerCase())).map(c => {
            const l = lastOf(c.id), n = unread(c.id), nm = nameOf(c)
            return (
              <li key={c.id}><button className={`chatitem ${c.id === active ? 'active' : ''}`} onClick={() => { setActive(c.id); setView('chat') }}>
                {c.kind === 'group' ? <span className="av grp" aria-hidden>{nm.slice(0, 1).toUpperCase()}</span> : <Avatar name={nm} url={profs[c.other ?? '']?.avatar_url} online={online.has(c.other ?? '')} />}
                <div className="grow"><b>{nm}</b>{typers(c.id).length ? <small className="typing">{typingText(c)}<Dots /></small> : <small>{l ? `${l.sender_id === me.id ? 'You: ' : c.kind === 'group' ? (names[l.sender_id] ?? 'Member') + ': ' : ''}${l.body ?? (atts.some(x => x.message_id === l.id && isAudio(x.mime)) ? '🎤 Voice message' : '📎 File')}` : c.kind === 'group' ? 'Group created' : 'No messages yet'}</small>}</div>
                <div className="meta2">{l && <time>{time(l.created_at)}</time>}{n > 0 && c.id !== active && <span className="badge" aria-label={`${n} unread`}>{n}</span>}</div>
              </button></li>)
          })}
          {ordered.length === 0 && <li className="empty2"><b>No chats yet</b><br />Tap the red + button to find a friend by @username or ID, or to start a group.</li>}
        </ul>
        <button className="fab" onClick={() => setShowNew(true)} aria-label="New chat or group">+</button>
        <footer className="credit">{!isNativeApp && <a className="dl" href="https://github.com/20RajonAdil/MAAR-CHAT/releases/latest/download/maar-chat.apk">Download the Android app</a>}<div>MAAR Chat — Created and Developed by Md Adil Rajon</div></footer>
      </aside>

      <section className="main">
        {!active && <div className="nochat"><img src="/logo.svg" alt="" width={96} height={96} /><h2>MAAR Chat</h2><p>Pick a chat on the left, or tap + to find someone by @username or ID.</p></div>}
        {active && (<>
        <header className="mainhead">
          <button className="icon back" aria-label="Back to chats and members" onClick={() => setView('side')}>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button className="headbtn" onClick={() => isGroup ? setShowGroup(true) : activeConv?.other && setSheet(activeConv.other)} aria-label={isGroup ? `${title}, group info` : `View ${title}'s profile`}>
            {isGroup ? <span className="av grp" aria-hidden>{title.slice(0, 1).toUpperCase()}</span> : <Avatar name={title} url={profs[activeConv?.other ?? '']?.avatar_url} online={online.has(activeConv?.other ?? '')} />}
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
                <div className={`row ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''} ${menu === m.id ? 'sel' : ''}`}>
                  <div className="bubble" tabIndex={0} aria-haspopup="menu" {...press(m)}>
                    {!mine && first && isGroup && <button className="who" onClick={() => setSheet(m.sender_id)}>{names[m.sender_id] ?? 'Member'}</button>}
                    {!m.deleted_at && atts.filter(a => a.message_id === m.id).map(a => <AttView key={a.id} a={a} url={urls[a.id]} />)}
                    {m.deleted_at ? <i className="gone">🚫 This message was deleted</i>
                      : editing === m.id ? (
                        <form className="edit" onSubmit={e => { e.preventDefault(); saveEdit(m.id) }} onKeyDown={e => e.key === 'Escape' && setEditing(null)}>
                          <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} aria-label="Edit message" maxLength={4000} />
                          <button>Save</button><button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
                        </form>
                      ) : <span className="txt">{m.body}</span>}
                    {editing !== m.id && <span className="stamp">{m.edited_at && !m.deleted_at && 'edited '}{time(m.created_at)}{mine && !m.deleted_at && <Ticks state={tickOf(m)} />}</span>}
                    {menu === m.id && (<>
                      <div className="scrim" onClick={() => setMenu(null)} />
                      <div className="menu" role="menu">
                        {m.body && <button role="menuitem" onClick={() => { navigator.clipboard.writeText(m.body ?? ''); setMenu(null) }}>Copy</button>}
                        {mine && (m.body || !atts.some(x => x.message_id === m.id)) && <button role="menuitem" onClick={() => open(m)}>Edit</button>}
                        {mine && <button role="menuitem" className="danger" onClick={() => remove(m.id)}>Delete for everyone</button>}
                      </div></>)}
                    {mine && outbox[m.id] === true && <button className="retry" onClick={() => retry(m.id)}>Not sent. Tap to retry</button>}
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
        </>)}
      </section>
      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button className="ghost" onClick={() => setNotice('')}>Dismiss</button>
        </div>)}
      {sheet && profs[sheet] && (
        <ProfileSheet key={sheet} p={profs[sheet]} isMe={sheet === me.id} meAdmin={me.is_admin} onSignOut={onSignOut}
          onDeleted={id => { setSheet(null); setProfs(cur => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id))); loadConvs() }} online={online.has(sheet)} onClose={() => setSheet(null)}
          blocked={blocked.includes(sheet)} onBlock={sheet === me.id ? undefined : () => toggleBlock(sheet)}
          onMessage={() => { const n = profs[sheet].numeric_id; setSheet(null); startChat(n) }}
          onSaved={x => { setProfs(cur => ({ ...cur, [x.id]: x })); setNames(cur => ({ ...cur, [x.id]: x.display_name })) }} />)}
      {showNew && <NewChat contacts={contactProfs} online={online} onClose={() => setShowNew(false)} onChat={startChat} onCreateGroup={createGroup}
        onRemoveContact={async id => { await supabase.from('contacts').delete().eq('owner_id', me.id).eq('contact_id', id); loadConvs() }} />}
      {showGroup && activeConv?.kind === 'group' && <GroupSheet conv={{ id: activeConv.id, name: activeConv.name ?? 'Group' }} members={members[activeConv.id] ?? []} profs={profs} meId={me.id}
        contacts={contactProfs} online={online} onClose={() => setShowGroup(false)} onChanged={loadConvs} onLeft={() => { setShowGroup(false); setActive(''); setView('side'); loadConvs() }}
        onProfile={id => { setShowGroup(false); setSheet(id) }} />}
      {incoming && (
        <div className="incoming" role="alertdialog" aria-label="Incoming call">
          <p className="inapp">MAAR Chat {incoming.video ? 'video' : 'audio'} call</p>
          <div className="inrings"><div className="bigav">{profs[incoming.caller_id]?.avatar_url ? <img src={profs[incoming.caller_id].avatar_url!} alt="" /> : <span aria-hidden>{(names[incoming.caller_id] ?? '?').slice(0, 1).toUpperCase()}</span>}</div></div>
          <h2>{names[incoming.caller_id] ?? 'Someone'}</h2>
          <p className="insub">{convs.find(c => c.id === incoming.conversation_id)?.kind === 'group' ? `${convs.find(c => c.id === incoming.conversation_id)?.name} · ` : ''}is calling you…</p>
          <div className="inacts">
            <div><button className="decline" aria-label="Decline call" onClick={() => setIncoming(null)}>✕</button><span>Decline</span></div>
            <div><button className="answer" aria-label="Answer call" onClick={() => { setActive(incoming.conversation_id); setView('chat'); setJoinReq({ conv: incoming.conversation_id, video: incoming.video, n: Date.now() }); setIncoming(null) }}>{incoming.video ? '🎥' : '📞'}</button><span>Answer</span></div>
          </div>
        </div>)}
    </div>
  )
}
