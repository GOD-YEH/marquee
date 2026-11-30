import { useState } from 'react';
import { login, normalizeServer, publicInfo, type Session } from '../api/jellyfin';

export default function Login({ onLogin }: { onLogin: (s: Session) => Promise<void> }) {
  const [step, setStep] = useState<'server' | 'user'>('server');
  const [server, setServer] = useState('');
  const [serverName, setServerName] = useState('');
  const [user, setUser] = useState('');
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
            <p className="muted">
              {serverName} · {server}
            </p>
            <input autoFocus placeholder="Username" value={user} onChange={(e) => setUser(e.target.value)} />
            <input type="password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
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
