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
type Peer = { name: string; muted?: boolean; cam?: boolean }
type Roster = Record<string, Peer>
type Avatars = Record<string, { avatar_url: string | null }>
const RING_TIMEOUT = 45000
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

const Ico = {
  mic: <path d="M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.92V22h2v-3.08A7 7 0 0019 12z" fill="currentColor" />,
  cam: <path d="M15 8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2v-2.5l5 3.5V7l-5 3.5z" fill="currentColor" />,
  flip: <path d="M12 5V1L7 6l5 5V7a5 5 0 015 5h2a7 7 0 00-7-7zm-5 7H5a7 7 0 007 7v4l5-5-5-5v4a5 5 0 01-5-5z" fill="currentColor" />,
  end: <path transform="rotate(135 12 12)" d="M6.6 10.8a15 15 0 006.6 6.6l2.2-2.2a1 1 0 011-.25c1.1.37 2.3.57 3.6.57a1 1 0 011 1V20a1 1 0 01-1 1C10.6 21 3 13.4 3 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.3.2 2.5.57 3.6a1 1 0 01-.25 1z" fill="currentColor" />,
  phone: <path d="M6.6 10.8a15 15 0 006.6 6.6l2.2-2.2a1 1 0 011-.25c1.1.37 2.3.57 3.6.57a1 1 0 011 1V20a1 1 0 01-1 1C10.6 21 3 13.4 3 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.3.2 2.5.57 3.6a1 1 0 01-.25 1z" fill="currentColor" />,
}
const Svg = ({ children, off }: { children: React.ReactNode; off?: boolean }) => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>{children}{off && <path d="M4 3.5l16.5 17" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />}</svg>)

function Face({ name, url, size }: { name: string; url?: string | null; size: number }) {
  return <span className="cface" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden>
    {url ? <img src={url} alt="" /> : (name.trim()[0] ?? '?').toUpperCase()}</span>
}

function Tile({ stream, name, url, video, selfView, micOff, local }:
  { stream?: MediaStream; name: string; url?: string | null; video: boolean; selfView?: boolean; micOff?: boolean; local?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current) ref.current.srcObject = stream ?? null }, [stream])
  return (
    <div className="ctile">
      <video ref={ref} autoPlay playsInline muted={local} className={`${video ? '' : 'novid'} ${selfView ? 'mirror' : ''}`} />
      {!video && <div className="ctilefill"><Face name={name} url={url} size={84} /></div>}
      <span className="clabel">{micOff && <i aria-label="Muted">🔇</i>}{name}</span>
    </div>)
}

export default function Call({ me, convId, autoJoin, profs = {}, title }:
  { me: Profile; convId: string; autoJoin?: { video: boolean; n: number } | null; profs?: Avatars; title: string }) {
  const [roster, setRoster] = useState<Roster>({})
  const [joined, setJoined] = useState(false)
  const [withVideo, setWithVideo] = useState(false)
  const [streams, setStreams] = useState<Record<string, MediaStream>>({})
  const [local, setLocal] = useState<MediaStream>()
  const [muted, setMuted] = useState(false)
  const [camOff, setCamOff] = useState(false)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [err, setErr] = useState('')
  const [ui, setUi] = useState(true)
  const [swap, setSwap] = useState(false)
  const [secs, setSecs] = useState(0)
  const [noAnswer, setNoAnswer] = useState(false)
  const ch = useRef<ReturnType<typeof supabase.channel>>()
  const pcs = useRef(new Map<string, RTCPeerConnection>())
  const queued = useRef(new Map<string, RTCIceCandidateInit[]>())
  const localRef = useRef<MediaStream>()
  const joinedRef = useRef(false)
  const iCalled = useRef(false)
  const connectedAt = useRef(0)
  const callEventId = useRef('')

  const send = (to: string, type: string, data: unknown) =>
    ch.current?.send({ type: 'broadcast', event: 'signal', payload: { from: me.id, to, type, data } })
  const announce = (m: boolean, cam: boolean) => ch.current?.track({ name: me.display_name, muted: m, cam })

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
      const st = c.presenceState() as Record<string, Peer[]>
      const r: Roster = {}
      for (const [id, v] of Object.entries(st)) r[id] = { name: v[0]?.name ?? 'Member', muted: v[0]?.muted, cam: v[0]?.cam }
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
      localRef.current = s; setLocal(s); setWithVideo(video); setMuted(false); setCamOff(false); setFacing('user')
      setNoAnswer(false); setSecs(0); connectedAt.current = 0; setUi(true); setSwap(false)
      joinedRef.current = true; setJoined(true)
      const alone = Object.keys(roster).filter(id => id !== me.id).length === 0
      iCalled.current = ring && alone
      if (ring && alone) { // rings everyone else
        const { data } = await supabase.from('call_events').insert({ conversation_id: convId, video }).select('id').single()
        callEventId.current = data?.id ?? ''
      }
      await announce(false, video)
    } catch (e) {
      const n = (e as DOMException).name
      setErr(n === 'NotAllowedError' ? 'Microphone or camera access was blocked. Allow it in your settings and try again.'
        : n === 'NotFoundError' ? 'No microphone or camera was found on this device.' : 'Could not start the call.')
    }
  }
  function leave() {
    // Hung up before anyone answered: tell the other phones to stop ringing.
    if (iCalled.current && callEventId.current && !connectedAt.current) {
      supabase.from('call_events').update({ ended_at: new Date().toISOString() }).eq('id', callEventId.current).then(() => {})
    }
    iCalled.current = false; callEventId.current = ''
    joinedRef.current = false
    ch.current?.untrack()
    for (const id of [...pcs.current.keys()]) drop(id)
    localRef.current?.getTracks().forEach(t => t.stop()); localRef.current = undefined
    setLocal(undefined); setJoined(false)
  }
  function toggleMute() { const on = muted; localRef.current?.getAudioTracks().forEach(t => (t.enabled = on)); setMuted(!on); announce(!on, withVideo && !camOff) }
  function toggleCam() { const on = camOff; localRef.current?.getVideoTracks().forEach(t => (t.enabled = on)); setCamOff(!on); announce(muted, on) }
  function applyTrack(nt: MediaStreamTrack) {
    const st = localRef.current
    if (!st) return
    nt.enabled = !camOff
    pcs.current.forEach(pc => pc.getSenders().find(x => x.track?.kind === 'video' || x.track === null)?.replaceTrack(nt))
    st.getVideoTracks().forEach(t => { st.removeTrack(t); t.stop() })
    st.addTrack(nt)
    setLocal(new MediaStream(st.getTracks()))
  }
  async function flip() {
    const old = localRef.current?.getVideoTracks()[0]
    if (!old || !localRef.current) return
    const next = facing === 'user' ? 'environment' : 'user'
    const oldId = old.getSettings().deviceId
    old.stop() // phones usually can't open a second camera while the first is still running
    const cam = (c: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ video: c }).then(s => s.getVideoTracks()[0])
    try {
      let nt: MediaStreamTrack
      try { nt = await cam({ facingMode: { exact: next } }) }
      catch {
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')
        const other = cams.find(d => d.deviceId && d.deviceId !== oldId)
        if (!other) throw new Error('no other camera')
        nt = await cam({ deviceId: { exact: other.deviceId } })
      }
      applyTrack(nt); setFacing(next)
    } catch {
      try { applyTrack(await cam({ facingMode: facing })) } catch { /* camera lost */ }
      setErr('Could not switch the camera on this device.')
    }
  }

  useEffect(() => { if (autoJoin && !joinedRef.current) join(autoJoin.video, false) }, [autoJoin?.n])

  const others = Object.entries(roster).filter(([id]) => id !== me.id)
  const connected = Object.keys(streams).length > 0

  useEffect(() => { // call timer starts when the first person is actually connected
    if (!joined || !connected) return
    if (!connectedAt.current) connectedAt.current = Date.now()
    const iv = setInterval(() => setSecs(Math.floor((Date.now() - connectedAt.current) / 1000)), 500)
    return () => clearInterval(iv)
  }, [joined, connected])

  useEffect(() => { // nobody picked up
    if (!joined || others.length > 0) { setNoAnswer(false); return }
    const t = setTimeout(() => setNoAnswer(true), RING_TIMEOUT)
    return () => clearTimeout(t)
  }, [joined, others.length])

  useEffect(() => { // keep the screen on during a call
    if (!joined) return
    let lock: { release: () => Promise<void> } | undefined
    ;(navigator as any).wakeLock?.request('screen').then((l: typeof lock) => { lock = l }).catch(() => {})
    return () => { lock?.release().catch(() => {}) }
  }, [joined])

  useEffect(() => { // soft ringback tone for the caller while waiting
    if (!joined || others.length > 0 || noAnswer || !iCalled.current) return
    let ac: AudioContext
    try { ac = new AudioContext() } catch { return }
    const beep = () => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 425; g.gain.value = 0.08; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 1) }
    beep(); const iv = setInterval(beep, 3000)
    return () => { clearInterval(iv); ac.close().catch(() => {}) }
  }, [joined, others.length, noAnswer])

  const one = others.length === 1 ? others[0] : null
  const remoteVideo = (id: string) => !!roster[id]?.cam
  const status = others.length === 0 ? (noAnswer ? 'No answer' : iCalled.current ? 'Calling…' : 'Connecting…')
    : connected ? clock(secs) : 'Connecting…'
  const heading = one ? one[1].name : title
  const bigVideo = !!one && remoteVideo(one[0])

  return (
    <>
      {!joined && (
        <div className="callbtns">
          {others.length > 0 && <span className="live">Call live · {others.length}</span>}
          <button className="icon" aria-label={others.length ? 'Join audio call' : 'Start audio call'} onClick={() => join(false)}><svg viewBox="0 0 24 24" width="22" height="22">{Ico.phone}</svg></button>
          <button className="icon" aria-label={others.length ? 'Join video call' : 'Start video call'} onClick={() => join(true)}><svg viewBox="0 0 24 24" width="24" height="24">{Ico.cam}</svg></button>
        </div>
      )}
      {err && <p role="alert" className="err callerr">{err}</p>}
      {joined && (
        <section className="cscreen" aria-label="Call" onClick={() => (bigVideo || withVideo) && setUi(u => !u)}>
          {/* ---- stage ---- */}
          {others.length === 0 && (
            <div className="cwait">
              <div className={noAnswer ? 'rings' : 'rings pulse'}><Face name={title} url={undefined} size={132} /></div>
            </div>)}

          {one && (
            <>
              <div className="cmain">
                {swap && withVideo
                  ? <Tile stream={local} name="You" video={!camOff} selfView={facing === 'user'} local />
                  : <Tile stream={streams[one[0]]} name={one[1].name} url={profs[one[0]]?.avatar_url} video={remoteVideo(one[0])} micOff={one[1].muted} />}
              </div>
              {withVideo && (
                <button className="cpip" aria-label="Swap video views" onClick={e => { e.stopPropagation(); setSwap(s => !s) }}>
                  {swap ? <Tile stream={streams[one[0]]} name={one[1].name} url={profs[one[0]]?.avatar_url} video={remoteVideo(one[0])} />
                        : <Tile stream={local} name="You" video={!camOff} selfView={facing === 'user'} local />}
                </button>)}
            </>)}

          {others.length > 1 && (
            <div className="cgrid">
              <Tile stream={local} name={`${me.display_name} (you)`} video={withVideo && !camOff} selfView={facing === 'user'} micOff={muted} local />
              {others.map(([id, p]) => <Tile key={id} stream={streams[id]} name={p.name} url={profs[id]?.avatar_url} video={remoteVideo(id)} micOff={p.muted} />)}
            </div>)}

          {/* ---- overlays ---- */}
          <header className={`ctop ${ui || !bigVideo ? '' : 'hide'}`}>
            <b>{heading}</b>
            <span aria-live="polite">{status}{others.length > 1 && connected ? ` · ${others.length + 1} in call` : ''}</span>
          </header>
          {others.length <= 1 && !bigVideo && one && (
            <div className="cmid"><Face name={one[1].name} url={profs[one[0]]?.avatar_url} size={132} /></div>)}

          <div className={`cbar ${ui || !bigVideo ? '' : 'hide'}`} onClick={e => e.stopPropagation()}>
            <button className={`cbtn ${muted ? 'on' : ''}`} onClick={toggleMute} aria-pressed={muted} aria-label={muted ? 'Unmute' : 'Mute'}>
              <Svg off={muted}>{Ico.mic}</Svg><small>{muted ? 'Unmute' : 'Mute'}</small></button>
            {withVideo && <button className={`cbtn ${camOff ? 'on' : ''}`} onClick={toggleCam} aria-pressed={camOff} aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}>
              <Svg off={camOff}>{Ico.cam}</Svg><small>{camOff ? 'Camera on' : 'Camera'}</small></button>}
            {withVideo && <button className="cbtn" onClick={flip} aria-label="Switch camera"><Svg>{Ico.flip}</Svg><small>Flip</small></button>}
            <button className="cbtn endbtn" onClick={leave} aria-label="End call"><Svg>{Ico.end}</Svg><small>End</small></button>
          </div>
        </section>
      )}
    </>
  )
}
