import { useEffect, useState } from 'react'
import { supabase, configured } from './supabase'
import Chat, { Profile } from './Chat'

export default function App() {
  const [step, setStep] = useState<'loading' | 'code' | 'name' | 'chat'>('loading')
  const [me, setMe] = useState<Profile | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!configured) return
    (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        const { data } = await supabase.from('profiles').select('id, numeric_id, display_name').eq('id', session.user.id).maybeSingle()
        if (data) { setMe(data); return setStep('chat') }
      }
      setStep('code')
    })()
  }, [])

  async function checkCode(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { data, error } = await supabase.functions.invoke('verify-access-code', { body: { code } })
    setBusy(false)
    if (error || !data?.ok) return setError('That access code is not correct. Check it and try again.')
    setStep('name')
  }
  async function register(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) {
      const { error } = await supabase.auth.signInAnonymously()
      if (error) { setBusy(false); return setError('Could not create your account. Try again.') }
    }
    const { data, error } = await supabase.rpc('register_profile', { code, name })
    setBusy(false)
    if (error || !data) return setError('Registration failed. Check your name and try again.')
    setMe(data as Profile); setStep('chat')
  }

  if (!configured) return (
    <main className="welcome"><img src="/logo.svg" alt="MAAR Chat logo" width={72} height={72} /><h1>MAAR Chat</h1>
      <p>Setup needed: add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild.</p></main>)
  if (step === 'loading') return <main className="welcome"><img src="/logo.svg" alt="MAAR Chat" width={72} height={72} /></main>
  if (step === 'chat' && me) return <Chat me={me} />
  return (
    <main className="welcome">
      <img src="/logo.svg" alt="MAAR Chat logo" width={96} height={96} />
      <h1>MAAR Chat</h1>
      {step === 'code' ? (
        <form onSubmit={checkCode}>
          <p>Enter the access code to join the room.</p>
          <label htmlFor="code">Access code</label>
          <input id="code" inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} />
          <p role="alert" className="err">{error}</p>
          <button disabled={busy || !code}>{busy ? 'Checking…' : 'Continue'}</button>
        </form>
      ) : (
        <form onSubmit={register}>
          <p>Choose the name others will see.</p>
          <label htmlFor="name">Display name</label>
          <input id="name" className="plain" autoComplete="nickname" maxLength={40} value={name} onChange={e => setName(e.target.value)} />
          <p role="alert" className="err">{error}</p>
          <button disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Join chat'}</button>
        </form>
      )}
      <footer>MAAR Chat — Created and Developed by Md Adil Rajon</footer>
    </main>
  )
}
