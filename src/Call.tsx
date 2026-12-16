import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { Profile } from './Chat'

const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined
const ice: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    ...(turnUrl ? [{ urls: turnUrl, username: import.meta.env.VITE_TURN_USER as string, credential: import.meta.env.VITE_TURN_PASS as string }] : []),
  ],
}
type Roster = Record<string, string>

function Tile({ stream, name, muted, video }: { stream?: MediaStream; name: string; muted?: boolean; video: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current) ref.current.srcObject = stream ?? null }, [stream])
  const hasVideo = video && stream?.getVideoTracks().some(t => t.enabled)
  return (
    <div className="tile">
      <video ref={ref} autoPlay playsInline muted={muted} className={hasVideo ? '' : 'hidden'} />
      {!hasVideo && <div className="avatar" aria-hidden>{name.slice(0, 1).toUpperCase()}</div>}
      <span className="label">{name}</span>
    </div>
  )
}

export default function Call({ me, convId, autoJoin }: { me: Profile; convId: string; autoJoin?: { video: boolean; n: number } | null }) {
  const [roster, setRoster] = useState<Roster>({})
  const [joined, setJoined] = useState(false)
  const [withVideo, setWithVideo] = useState(false)
  const [streams, setStreams] = useState<Record<string, MediaStream>>({})
  const [local, setLocal] = useState<MediaStream>()
  const [muted, setMuted] = useState(false)
  const [camOff, setCamOff] = useState(false)
  const [err, setErr] = useState('')
  const ch = useRef<ReturnType<typeof supabase.channel>>()
  const pcs = useRef(new Map<string, RTCPeerConnection>())
  const queued = useRef(new Map<string, RTCIceCandidateInit[]>())
  const localRef = useRef<MediaStream>()
  const joinedRef = useRef(false)

  const send = (to: string, type: string, data: unknown) =>
    ch.current?.send({ type: 'broadcast', event: 'signal', payload: { from: me.id, to, type, data } })

  function makePc(id: string) {
    const pc = new RTCPeerConnection(ice)
    localRef.current?.getTracks().forEach(t => pc.addTrack(t, localRef.current!))
    pc.onicecandidate = e => { if (e.candidate) send(id, 'ice', e.candidate.toJSON()) }
    pc.ontrack = e => setStreams(s => ({ ...s, [id]: e.streams[0] }))
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') setErr('A connection dropped. Leave and rejoin the call if audio or video stops.') }
    pcs.current.set(id, pc)
    return pc
  }
  function drop(id: string) {
    pcs.current.get(id)?.close(); pcs.current.delete(id); queued.current.delete(id)
    setStreams(s => { const n = { ...s }; delete n[id]; return n })
  }
  async function reconcile(r: Roster) {
    if (!joinedRef.current) return
    for (const id of Object.keys(r)) {
      if (id === me.id || pcs.current.has(id)) continue
      const pc = makePc(id)
      if (me.id < id) { // the lower ID always makes the offer
        await pc.setLocalDescription(await pc.createOffer())
        send(id, 'offer', pc.localDescription)
      }
    }
    for (const id of [...pcs.current.keys()]) if (!(id in r)) drop(id)
  }
  async function onSignal(p: { from: string; to: string; type: string; data: any }) {
    if (p.to !== me.id || !joinedRef.current) return
    const pc = pcs.current.get(p.from) ?? makePc(p.from)
    if (p.type === 'ice') {
      if (pc.remoteDescription) await pc.addIceCandidate(p.data).catch(() => {})
      else queued.current.set(p.from, [...(queued.current.get(p.from) ?? []), p.data])
      return
    }
    await pc.setRemoteDescription(p.data)
    for (const c of queued.current.get(p.from) ?? []) await pc.addIceCandidate(c).catch(() => {})
    queued.current.delete(p.from)
    if (p.type === 'offer') {
      await pc.setLocalDescription(await pc.createAnswer())
      send(p.from, 'answer', pc.localDescription)
    }
  }

  useEffect(() => {
    const c = supabase.channel(`call-${convId}`, { config: { presence: { key: me.id } } })
    c.on('presence', { event: 'sync' }, () => {
      const st = c.presenceState() as Record<string, { name: string }[]>
      const r: Roster = {}
      for (const [id, v] of Object.entries(st)) r[id] = v[0]?.name ?? 'Member'
      setRoster(r); reconcile(r)
    })
    c.on('broadcast', { event: 'signal' }, ({ payload }) => onSignal(payload))
    c.subscribe()
    ch.current = c
    return () => { leave(); supabase.removeChannel(c) }
  }, [])

  async function join(video: boolean, ring = true) {
    setErr('')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user' } : false })
      localRef.current = s; setLocal(s); setWithVideo(video); setMuted(false); setCamOff(false)
      joinedRef.current = true; setJoined(true)
      if (ring && Object.keys(roster).filter(id => id !== me.id).length === 0) // first in: ring everyone else
        await supabase.from('call_events').insert({ conversation_id: convId, video })
      await ch.current?.track({ name: me.display_name })
    } catch (e) {
      const n = (e as DOMException).name
      setErr(n === 'NotAllowedError' ? 'Microphone or camera access was blocked. Allow it in your browser settings and try again.'
        : n === 'NotFoundError' ? 'No microphone or camera was found on this device.' : 'Could not start the call.')
    }
  }
  function leave() {
    joinedRef.current = false
    ch.current?.untrack()
    for (const id of [...pcs.current.keys()]) drop(id)
    localRef.current?.getTracks().forEach(t => t.stop()); localRef.current = undefined
    setLocal(undefined); setJoined(false)
  }
  function toggleMute() { const on = muted; localRef.current?.getAudioTracks().forEach(t => (t.enabled = on)); setMuted(!on) }
  function toggleCam() { const on = camOff; localRef.current?.getVideoTracks().forEach(t => (t.enabled = on)); setCamOff(!on) }

  useEffect(() => { if (autoJoin && !joinedRef.current) join(autoJoin.video, false) }, [autoJoin?.n])

  const others = Object.entries(roster).filter(([id]) => id !== me.id)
  return (
    <>
      {!joined && (
        <div className="callbtns">
          {others.length > 0 && <span className="live">Call live · {others.length}</span>}
          <button className="icon" aria-label={others.length ? 'Join audio call' : 'Start audio call'} onClick={() => join(false)}>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M6.6 10.8a15 15 0 006.6 6.6l2.2-2.2a1 1 0 011-.25c1.1.37 2.3.57 3.6.57a1 1 0 011 1V20a1 1 0 01-1 1C10.6 21 3 13.4 3 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.3.2 2.5.57 3.6a1 1 0 01-.25 1z" fill="currentColor" /></svg></button>
          <button className="icon" aria-label={others.length ? 'Join video call' : 'Start video call'} onClick={() => join(true)}>
            <svg viewBox="0 0 24 24" width="24" height="24"><path d="M15 8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2v-2.5l5 3.5V7l-5 3.5z" fill="currentColor" /></svg></button>
        </div>
      )}
      {err && <p role="alert" className="err callerr">{err}</p>}
      {joined && (
        <section className="call" aria-label="Call">
          <div className="grid">
            <Tile stream={local} name={`${me.display_name} (you)`} muted video={withVideo && !camOff} />
            {others.map(([id, name]) => <Tile key={id} stream={streams[id]} name={name} video />)}
          </div>
          {others.length === 0 && <p className="wait">Waiting for others to join…</p>}
          <div className="controls">
            <button onClick={toggleMute} aria-pressed={muted}>{muted ? 'Unmute' : 'Mute'}</button>
            {withVideo && <button onClick={toggleCam} aria-pressed={camOff}>{camOff ? 'Camera on' : 'Camera off'}</button>}
            <button className="leave" onClick={leave}>Leave call</button>
          </div>
        </section>
      )}
    </>
  )
}
