import { useEffect, useRef, useState } from 'react';
import {
  login,
  normalizeServer,
  publicInfo,
  quickConnectApproved,
  quickConnectEnabled,
  quickConnectLogin,
  quickConnectStart,
  type Session,
} from '../api/jellyfin';
import { IS_WEB } from '../platform';

/** Who was signed in when the server ended the session, so they can sign straight back in. */
export type Relogin = { server: string; serverName?: string; userName: string };

const POLL_MS = 3000;

export default function Login({ onLogin, relogin }: { onLogin: (s: Session) => Promise<void>; relogin?: Relogin | null }) {
  const [step, setStep] = useState<'server' | 'user' | 'quick'>(relogin ? 'user' : 'server');
  const [server, setServer] = useState(relogin?.server ?? '');
  const [serverName, setServerName] = useState(relogin?.serverName ?? '');
  const [user, setUser] = useState(relogin?.userName ?? '');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [quickOn, setQuickOn] = useState(false);
  const [quick, setQuick] = useState<{ code: string; secret: string } | null>(null);
  const onLoginRef = useRef(onLogin);
  onLoginRef.current = onLogin;

  // Offer Quick Connect only when the server has it turned on.
  useEffect(() => {
    if (step !== 'user' || !server) return;
    let alive = true;
    quickConnectEnabled(server).then((on) => alive && setQuickOn(on));
    return () => {
      alive = false;
    };
  }, [step, server]);

  // While a code is showing, ask the server every few seconds whether it was approved.
  useEffect(() => {
    if (step !== 'quick' || !quick) return;
    let alive = true;
    let timer = 0;
    const poll = async () => {
      let approved = false;
      try {
        approved = await quickConnectApproved(server, quick.secret);
      } catch (e: any) {
        if (!alive) return;
        if (e?.status === 404) {
          setQuick(null);
          setErr('That code has expired.');
          return;
        }
        // Anything else (a network blip): keep waiting.
      }
      if (!alive) return;
      if (!approved) {
        timer = window.setTimeout(poll, POLL_MS);
        return;
      }
      try {
        const s = await quickConnectLogin(server, quick.secret);
        if (alive) await onLoginRef.current({ ...s, serverName });
      } catch (e: any) {
        if (alive) {
          setQuick(null);
          setErr(e?.message || 'Quick Connect sign-in failed.');
        }
      }
    };
    timer = window.setTimeout(poll, POLL_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [step, quick, server, serverName]);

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
      if (IS_WEB && location.protocol === 'https:' && url.startsWith('http:'))
        // Browsers block an http:// server from a page served over https://.
        setErr(`This page is served over https, so the browser won't connect to ${url}. Use your server's https address.`);
      else if (IS_WEB)
        setErr(`Couldn't reach a Jellyfin server at ${url}. Check the address and port (usually :8096), and that the server allows this site in its CORS settings.`);
      else setErr(`Couldn't reach a Jellyfin server at ${url}. Check the address and port (usually :8096).`);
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

  const startQuick = async () => {
    setErr('');
    setBusy(true);
    try {
      const r = await quickConnectStart(server);
      setQuick({ code: r.Code, secret: r.Secret });
      setStep('quick');
    } catch (e: any) {
      setErr(e?.status === 401 ? 'Quick Connect is turned off on this server.' : e?.message || "Couldn't start Quick Connect.");
    } finally {
      setBusy(false);
    }
  };

  const where = <p className="muted">{[serverName, server].filter(Boolean).join(' · ')}</p>;

  return (
    <div className="login">
      <div className="login-glow" />
      <div className="login-card">
        <div className="brand big">
          <span className="brand-dot" />
          Marquee
        </div>
        {step === 'server' && (
          <form onSubmit={connect}>
            <h1>Connect to Jellyfin</h1>
            <p className="muted">Enter your server address.</p>
            <input
              autoFocus
              aria-label="Server address"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              placeholder="192.168.1.10:8096 or https://jellyfin.example.com"
              value={server}
              onChange={(e) => setServer(e.target.value)}
            />
            {err && <div className="form-error" role="alert">{err}</div>}
            <button className="btn primary wide" disabled={busy || !server.trim()}>
              {busy ? 'Connecting…' : 'Continue'}
            </button>
          </form>
        )}
        {step === 'user' && (
          <form onSubmit={signIn}>
            <h1>Sign in</h1>
            {where}
            {relogin && <div className="notice">You were signed out by the server. Sign in again to continue.</div>}
            <input
              autoFocus={!user}
              aria-label="Username"
              autoComplete="username"
              spellCheck={false}
              placeholder="Username"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
            <input
              autoFocus={!!user}
              type="password"
              aria-label="Password"
              autoComplete="current-password"
              placeholder="Password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
            />
            {err && <div className="form-error" role="alert">{err}</div>}
            <button className="btn primary wide" disabled={busy || !user}>
              {busy ? 'Signing in…' : 'Sign In'}
            </button>
            {quickOn && (
              <button type="button" className="btn glass wide" disabled={busy} onClick={startQuick}>
                Use Quick Connect
              </button>
            )}
            <button
              type="button"
              className="btn link"
              onClick={() => {
                setErr('');
                setQuickOn(false);
                setStep('server');
              }}
            >
              Change server
            </button>
          </form>
        )}
        {step === 'quick' && (
          <div className="login-step">
            <h1>Quick Connect</h1>
            {where}
            <p>
              On a phone or computer where you're signed in to Jellyfin, open your user settings, choose <b>Quick Connect</b> and enter this
              code:
            </p>
            {quick ? (
              <>
                <div className="qc-code" aria-label={`Code ${quick.code}`}>
                  {quick.code.length === 6 ? `${quick.code.slice(0, 3)} ${quick.code.slice(3)}` : quick.code}
                </div>
                <div className="qc-wait">
                  <div className="spinner small" />
                  Waiting for approval…
                </div>
              </>
            ) : (
              <button className="btn primary wide" disabled={busy} onClick={startQuick}>
                {busy ? 'Getting a code…' : 'Get a new code'}
              </button>
            )}
            {err && <div className="form-error" role="alert">{err}</div>}
            <button
              type="button"
              className="btn link"
              onClick={() => {
                setQuick(null);
                setErr('');
                setStep('user');
              }}
            >
              Use a password instead
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
