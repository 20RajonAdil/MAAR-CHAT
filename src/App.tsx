import { useState } from 'react'
import { supabase } from './supabase'

export default function App() {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [granted, setGranted] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const { data, error } = await supabase.functions.invoke('verify-access-code', { body: { code } })
    setBusy(false)
    if (error || !data?.ok) return setError('That access code is not correct. Check it and try again.')
    sessionStorage.setItem('maar_access_token', data.token)
    setGranted(true)
  }

  return (
    <main className="welcome">
      <img src="/logo.svg" alt="MAAR Chat logo" width={96} height={96} />
      <h1>MAAR Chat</h1>
      {granted ? (
        <p>Access granted. Registration and login arrive in the next milestone.</p>
      ) : (
        <form onSubmit={submit}>
          <p>Enter the access code to join the room.</p>
          <label htmlFor="code">Access code</label>
          <input id="code" inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} aria-describedby="err" />
          <p id="err" role="alert" className="err">{error}</p>
          <button disabled={busy || !code}>{busy ? 'Checking…' : 'Continue'}</button>
        </form>
      )}
      <footer>MAAR Chat — Created and Developed by Md Adil Rajon</footer>
    </main>
  )
}
