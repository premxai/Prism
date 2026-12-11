/** Sign in, sign up, magic link. Only shown when Supabase is configured. */
import { useState } from 'react'
import { supabase } from '../lib/supabase'

export function AuthDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setMessage(null)
    const client = supabase
    try {
      const { error } =
        mode === 'signup'
          ? await client.auth.signUp({ email, password })
          : await client.auth.signInWithPassword({ email, password })
      if (error) setMessage(error.message)
      else if (mode === 'signup') setMessage('Check your email to confirm, or just sign in if confirmation is off.')
      else onClose()
    } finally {
      setBusy(false)
    }
  }

  const magic = async (): Promise<void> => {
    if (!supabase || !email) {
      setMessage('Type your email first.')
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } })
    setBusy(false)
    setMessage(error ? error.message : 'Sent. Open the link in your email.')
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{mode === 'signin' ? 'Sign in' : 'Create an account'}</h3>
          <button className="icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="muted small">Keeps your lessons in your account, and puts the ones you share in the gallery.</p>
        <form onSubmit={(e) => void submit(e)}>
          <label className="field-label" htmlFor="email">
            Email
          </label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          <label className="field-label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          />
          <button className="primary wide" type="submit" disabled={busy}>
            {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <div className="row between">
          <button className="link" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
            {mode === 'signin' ? 'No account? Create one' : 'I already have an account'}
          </button>
          <button className="link" onClick={() => void magic()} disabled={busy}>
            Email me a link instead
          </button>
        </div>
        {message && <div className="banner">{message}</div>}
      </div>
    </div>
  )
}
