import { useEffect, useState } from 'react'
import { supabase, configured } from './supabase'
import Chat, { Profile } from './Chat'

// Supabase Auth needs an email, so each @username maps to a private placeholder address. People only ever type username + password.
const DOMAIN = (import.meta.env.VITE_AUTH_EMAIL_DOMAIN as string | undefined) || 'maarchat.app'
const emailFor = (u: string) => `${u}@${DOMAIN}`
const USERNAME_RE = /^[a-z0-9_.]{3,20}$/
const clean = (s: string) => s.trim().replace(/^@/, '').toLowerCase()
const USER_HINT = 'Username: 3–20 letters, numbers, dots or underscores.'

type Step = 'loading' | 'auth' | 'claim' | 'chat'
const COLS = 'id, numeric_id, display_name, username, is_admin'

async function loadProfile(uid: string) {
  const { data } = await supabase.from('profiles').select(COLS).eq('id', uid).maybeSingle()
  return (data as Profile | null) ?? null
}

export default function App() {
  const [step, setStep] = useState<Step>('loading')
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [me, setMe] = useState<Profile | null>(null)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!configured) return
    const { data: sub } = supabase.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') { setMe(null); setStep('auth') } })
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return setStep('auth')
      // getUser asks the server, so a deleted account is noticed here.
      const { error: ue } = await supabase.auth.getUser()
      if (ue && [401, 403, 404].includes(ue.status ?? 0)) { await supabase.auth.signOut(); return setStep('auth') }
      const p = await loadProfile(session.user.id)
      if (!p) { await supabase.auth.signOut(); return setStep('auth') }
      setMe(p)
      if (session.user.is_anonymous) { setUsername(p.username); setStep('claim') } else setStep('chat')
    })()
    return () => sub.subscription.unsubscribe()
  }, [])

  const isMode = (m: 'signin' | 'signup') => mode === m

  function fail(msg: string) { setBusy(false); setError(msg) }

  async function signIn(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const u = clean(username)
    if (!USERNAME_RE.test(u)) return fail('Enter your username (letters, numbers, dots or underscores).')
    const { data, error } = await supabase.auth.signInWithPassword({ email: emailFor(u), password: pw })
    if (error || !data.user) {
      const code = (error as { code?: string } | null)?.code ?? '', msg = error?.message ?? ''
      if (/fetch|network|load failed/i.test(msg) || error?.name === 'AuthRetryableFetchError') return fail('Cannot reach the server. Check your internet connection and try again.')
      if (code === 'email_not_confirmed') return fail('This account is not confirmed yet. The app owner must turn off "Confirm email" in Supabase.')
      if (error?.status === 429 || code === 'over_request_rate_limit') return fail('Too many attempts. Wait a minute and try again.')
      if (code === 'invalid_credentials') return fail(`No account matches @${u} with that password. New here? Tap "Create account" above.`)
      return fail('Could not sign in: ' + msg)
    }
    const p = await loadProfile(data.user.id)
    if (!p) { await supabase.auth.signOut(); return fail('This account no longer exists.') }
    setBusy(false); setPw(''); setMe(p); setStep('chat')
  }

  async function signUp(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const u = clean(username), n = name.trim()
    if (!n) return fail('Enter the name others will see.')
    if (!USERNAME_RE.test(u)) return fail(USER_HINT)
    if (pw.length < 8) return fail('Password must be at least 8 characters.')
    if (pw !== pw2) return fail('The two passwords do not match.')
    const { data: free } = await supabase.rpc('username_available', { u })
    if (free === false) return fail(`@${u} is already taken. Pick another username.`)
    let { data, error } = await supabase.auth.signUp({ email: emailFor(u), password: pw })
    if (error && /already/i.test(error.message)) {
      // an earlier attempt created the login but not the profile; finish it with the same password
      const r = await supabase.auth.signInWithPassword({ email: emailFor(u), password: pw })
      data = r.data as typeof data; error = r.error
    }
    if (error && (/fetch|network|load failed/i.test(error.message) || error.name === 'AuthRetryableFetchError')) return fail('Cannot reach the server. Check your internet connection and try again.')
    if (error && /signups? (are )?(not allowed|disabled)/i.test(error.message)) return fail('New accounts are switched off right now.')
    if (error && /rate limit/i.test(error.message)) return fail('Too many attempts. Wait a few minutes and try again.')
    if (error || !data?.session) return fail(error ? 'Could not create your account: ' + error.message : 'Account setup is not finished: the app owner must turn off "Confirm email" in Supabase.')
    const reg = await supabase.rpc('register_profile', { name: n, uname: u })
    if (reg.error || !reg.data) {
      await supabase.auth.signOut()
      return fail(/taken/.test(reg.error?.message ?? '') ? `@${u} is already taken. Pick another username.` : 'Registration failed. Check your details and try again.')
    }
    const p = await loadProfile(data.session.user.id)
    setBusy(false); setPw(''); setPw2(''); setMe(p ?? (reg.data as Profile)); setStep('chat')
  }

  // Old guest accounts: pick a username + password so nobody else can use the name.
  async function claim(e: React.FormEvent) {
    e.preventDefault(); if (!me) return
    setBusy(true); setError('')
    const u = clean(username)
    if (!USERNAME_RE.test(u)) return fail(USER_HINT)
    if (pw.length < 8) return fail('Password must be at least 8 characters.')
    if (pw !== pw2) return fail('The two passwords do not match.')
    const s = await supabase.rpc('set_username', { u })
    if (s.error) return fail(/taken/.test(s.error.message) ? `@${u} is already taken. Pick another username.` : 'Could not save that username.')
    const up = await supabase.auth.updateUser({ email: emailFor(u), password: pw })
    if (up.error) return fail('Could not set your password: ' + up.error.message)
    await supabase.auth.refreshSession()
    const p = await loadProfile(me.id)
    setBusy(false); setPw(''); setPw2(''); setMe(p ?? me); setStep('chat')
  }

  async function signOut() {
    await supabase.auth.signOut()
    setMe(null); setPw(''); setPw2(''); setError(''); setMode('signin'); setStep('auth')
  }

  if (!configured) return (
    <main className="welcome"><img src="/logo.svg" alt="MAAR Chat logo" width={72} height={72} /><h1>MAAR Chat</h1>
      <p>Setup needed: add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild.</p></main>)
  if (step === 'loading') return <main className="welcome"><img src="/logo.svg" alt="MAAR Chat" width={72} height={72} /></main>
  if (step === 'chat' && me) return <Chat me={me} onSignOut={signOut} />

  return (
    <main className="welcome">
      <img src="/logo.svg" alt="MAAR Chat logo" width={96} height={96} />
      <h1>MAAR Chat</h1>
      {step === 'claim' ? (
        <form onSubmit={claim}>
          <p>Secure your account. Choose a username and a password so nobody else can use your name, and so you can sign in on other devices.</p>
          <label htmlFor="cu">Username</label>
          <input id="cu" className="plain" autoComplete="username" autoCapitalize="none" maxLength={21} value={username} onChange={e => setUsername(e.target.value)} />
          <label htmlFor="cp">Password</label>
          <input id="cp" type="password" className="plain" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
          <label htmlFor="cp2">Repeat password</label>
          <input id="cp2" type="password" className="plain" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />
          <p role="alert" className="err">{error}</p>
          <button disabled={busy || !username || !pw}>{busy ? 'Saving…' : 'Secure my account'}</button>
        </form>
      ) : mode === 'signin' ? (
        <form onSubmit={signIn}>
          <div className="authtabs" role="tablist" aria-label="Sign in or create an account">
            <button type="button" role="tab" aria-selected={isMode('signin')} className={isMode('signin') ? 'on' : ''} onClick={() => { setMode('signin'); setError('') }}>Sign in</button>
            <button type="button" role="tab" aria-selected={isMode('signup')} className={isMode('signup') ? 'on' : ''} onClick={() => { setMode('signup'); setError('') }}>Create account</button>
          </div>
          <p>Welcome back. Sign in with your username and password.</p>
          <label htmlFor="u">Username</label>
          <input id="u" className="plain" autoComplete="username" autoCapitalize="none" placeholder="@adil" maxLength={21} value={username} onChange={e => setUsername(e.target.value)} />
          <label htmlFor="p">Password</label>
          <input id="p" type="password" className="plain" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} />
          <p role="alert" className="err">{error}</p>
          <button disabled={busy || !username || !pw}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <button type="button" className="link" onClick={() => { setMode('signup'); setError('') }}>New here? Create an account</button>
        </form>
      ) : (
        <form onSubmit={signUp}>
          <div className="authtabs" role="tablist" aria-label="Sign in or create an account">
            <button type="button" role="tab" aria-selected={isMode('signin')} className={isMode('signin') ? 'on' : ''} onClick={() => { setMode('signin'); setError('') }}>Sign in</button>
            <button type="button" role="tab" aria-selected={isMode('signup')} className={isMode('signup') ? 'on' : ''} onClick={() => { setMode('signup'); setError('') }}>Create account</button>
          </div>
          <p>New here? Pick a name, a username and a password. No code needed.</p>
          <label htmlFor="n">Display name</label>
          <input id="n" className="plain" autoComplete="nickname" maxLength={40} value={name} onChange={e => setName(e.target.value)} />
          <label htmlFor="su">Username (like @adil)</label>
          <input id="su" className="plain" autoComplete="username" autoCapitalize="none" maxLength={21} value={username} onChange={e => setUsername(e.target.value)} />
          <label htmlFor="sp">Password (8+ characters)</label>
          <input id="sp" type="password" className="plain" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
          <label htmlFor="sp2">Repeat password</label>
          <input id="sp2" type="password" className="plain" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />
          <p role="alert" className="err">{error}</p>
          <button disabled={busy || !name.trim() || !username || !pw}>{busy ? 'Creating…' : 'Create account'}</button>
          <button type="button" className="link" onClick={() => { setMode('signin'); setError('') }}>I already have an account</button>
        </form>
      )}
      <footer>MAAR Chat — Created and Developed by Md Adil Rajon</footer>
    </main>
  )
}
