import { useState } from 'react';
import { login, normalizeServer, publicInfo, type Session } from '../api/jellyfin';

/** Who was signed in when the server ended the session, so they can sign straight back in. */
export type Relogin = { server: string; serverName?: string; userName: string };

export default function Login({ onLogin, relogin }: { onLogin: (s: Session) => Promise<void>; relogin?: Relogin | null }) {
  const [step, setStep] = useState<'server' | 'user'>(relogin ? 'user' : 'server');
  const [server, setServer] = useState(relogin?.server ?? '');
  const [serverName, setServerName] = useState(relogin?.serverName ?? '');
  const [user, setUser] = useState(relogin?.userName ?? '');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    const url = normalizeServer(server);
    try {
      const info = await publicInfo(url);
      setServer(url);
      setServerName(info.ServerName);
      setStep('user');
    } catch {
      setErr(`Couldn't reach a Jellyfin server at ${url}. Check the address and port (usually :8096).`);
    } finally {
      setBusy(false);
    }
  };

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const s = await login(server, user, pw);
      await onLogin({ ...s, serverName });
    } catch (e: any) {
      setErr(e?.message || 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-glow" />
      <div className="login-card">
        <div className="brand big">
          <span className="brand-dot" />
          Marquee
        </div>
        {step === 'server' ? (
          <form onSubmit={connect}>
            <h1>Connect to Jellyfin</h1>
            <p className="muted">Enter your server address.</p>
            <input
              autoFocus
              placeholder="192.168.1.10:8096 or https://jellyfin.example.com"
              value={server}
              onChange={(e) => setServer(e.target.value)}
            />
            {err && <div className="form-error">{err}</div>}
            <button className="btn primary wide" disabled={busy || !server.trim()}>
              {busy ? 'Connecting…' : 'Continue'}
            </button>
          </form>
        ) : (
          <form onSubmit={signIn}>
            <h1>Sign in</h1>
            <p className="muted">{[serverName, server].filter(Boolean).join(' · ')}</p>
            {relogin && <div className="notice">You were signed out by the server. Sign in again to continue.</div>}
            <input autoFocus={!user} placeholder="Username" value={user} onChange={(e) => setUser(e.target.value)} />
            <input autoFocus={!!user} type="password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
            {err && <div className="form-error">{err}</div>}
            <button className="btn primary wide" disabled={busy || !user}>
              {busy ? 'Signing in…' : 'Sign In'}
            </button>
            <button type="button" className="btn link" onClick={() => setStep('server')}>
              Change server
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
