import { useState } from 'react'
import type { FormEvent } from 'react'
import PuffiesMark from '../components/PuffiesMark'
import { supabase } from '../lib/supabase'

export default function StaffLogin({ variant = 'staff' }: { variant?: 'staff' | 'admin' }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError(null)
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) setError(signInError.message)
    setBusy(false)
  }

  if (variant === 'admin') {
    return (
      <div className="admin-login">
        <div className="admin-login-brand">
          <PuffiesMark width={112} height={84} />
          <div className="admin-login-sub">Admin Panel</div>
        </div>
        <form className="admin-login-card" onSubmit={submit}>
          <div className="admin-login-heading">Sign in</div>
          <div className="admin-login-field">
            <label htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              type="email"
              autoComplete="username"
              placeholder="Enter email"
              value={email}
              onChange={e => {
                setEmail(e.target.value)
                setError(null)
              }}
              required
            />
          </div>
          <div className="admin-login-field">
            <label htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter admin password"
              value={password}
              onChange={e => {
                setPassword(e.target.value)
                setError(null)
              }}
              required
            />
            {error && <div className="admin-login-err">{error}</div>}
          </div>
          <button type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in →'}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--blue)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <form
        onSubmit={submit}
        style={{
          background: 'white',
          borderRadius: 20,
          padding: 28,
          width: '100%',
          maxWidth: 380,
          color: '#1a1a2e',
        }}
      >
        <div style={{ marginBottom: 8 }}>
          <img src="/icon-blue.png" alt="Puffies" width={132} height={92} style={{ display: 'block', height: 'auto' }} />
        </div>
        <div style={{ color: 'var(--fg2)', fontSize: 13, marginBottom: 24 }}>Staff sign in</div>

        <label className="field-label" htmlFor="staff-email">
          Email
        </label>
        <input
          id="staff-email"
          className="field"
          type="email"
          autoComplete="username"
          value={email}
          onChange={e => setEmail(e.target.value)}
          required
        />
        <div style={{ height: 12 }} />
        <label className="field-label" htmlFor="staff-password">
          Password
        </label>
        <input
          id="staff-password"
          className="field"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          required
        />

        {error && (
          <div style={{ color: 'var(--danger)', fontSize: 12, fontWeight: 600, marginTop: 12 }}>{error}</div>
        )}

        <button className="html-signin" type="submit" disabled={busy} style={{ width: '100%', marginTop: 20 }}>
          {busy ? 'Signing in…' : 'Sign in →'}
        </button>
        <div style={{ fontSize: 11, color: 'var(--fg2)', marginTop: 14, textAlign: 'center' }}>
          Kiosk and pre-order stay open to customers.
        </div>
      </form>
    </div>
  )
}
