import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  findServer,
  login,
  publicUsers,
  quickConnectApproved,
  quickConnectEnabled,
  quickConnectLogin,
  quickConnectStart,
  userImage,
  type PublicUser,
  type Session,
} from '../api/jellyfin';
import { imageWidth } from '../components/Card';
import { BackIcon, EyeIcon, UserIcon } from '../components/Icons';
import Img from '../components/Img';
import { IS_WEB } from '../platform';
import { transition } from '../transition';

/** Who was signed in: when the server ended the session they can sign straight back in, and after signing out the server is still filled in. */
export type Relogin = { server: string; serverName?: string; userName: string; expired: boolean };

type Step = 'server' | 'who' | 'user' | 'quick';
/** The order they're in, for which way the card moves. */
const STEPS: Step[] = ['server', 'who', 'user', 'quick'];

const POLL_MS = 3000;

export default function Login({ onLogin, relogin }: { onLogin: (s: Session) => void; relogin?: Relogin | null }) {
  const [step, setStep] = useState<Step>(!relogin ? 'server' : relogin.expired ? 'user' : 'who');
  const [server, setServer] = useState(relogin?.server ?? '');
  const [serverName, setServerName] = useState(relogin?.serverName ?? '');
  /** The people the server shows on its sign-in page (not here yet: undefined), and the one picked. */
  const [people, setPeople] = useState<PublicUser[]>();
  const [who, setWho] = useState<PublicUser>();
  const [user, setUser] = useState(relogin?.userName ?? '');
  const [pw, setPw] = useState('');
  const [seePw, setSeePw] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(false);
  const [quickOn, setQuickOn] = useState(false);
  const [quick, setQuick] = useState<{ code: string; secret: string } | null>(null);
  const pwField = useRef<HTMLInputElement>(null);
  const done = useRef(onLogin);
  done.current = onLogin;

  useEffect(() => {
    document.title = 'Marquee';
  }, []);

  /** On to another step, or back to an earlier one. */
  const show = (next: Step, more?: () => void) =>
    transition(STEPS.indexOf(next) < STEPS.indexOf(step) ? 'card-back' : 'card', () =>
      flushSync(() => {
        setErr('');
        setStep(next);
        more?.();
      }),
    );
  const fail = (text: string) => {
    setErr(text);
    setShake(true);
  };

  // Signed out: the server stays, for whoever watches next.
  useEffect(() => {
    if (!relogin || relogin.expired) return;
    let alive = true;
    publicUsers(relogin.server).then(
      (users) => alive && (users.length ? setPeople(users) : show('user')),
      () => alive && show('server'),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Offer Quick Connect only when the server has it turned on.
  const signingIn = step === 'who' || step === 'user';
  useEffect(() => {
    if (!signingIn || !server) return;
    let alive = true;
    void quickConnectEnabled(server).then((on) => alive && setQuickOn(on));
    return () => {
      alive = false;
    };
  }, [signingIn, server]);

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
        if (alive) done.current({ ...s, serverName });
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
    setBusy('server');
    const typed = server.trim();
    try {
      const found = await findServer(typed);
      const users = await publicUsers(found.server).catch(() => []);
      show(users.length ? 'who' : 'user', () => {
        setServer(found.server);
        setServerName(found.info.ServerName);
        setPeople(users);
        setWho(undefined);
        setUser('');
        setPw('');
      });
    } catch (e: any) {
      if (e?.answered) fail(`${e.message} Check the address and port.`);
      else if (IS_WEB && location.protocol === 'https:' && !/^https:/i.test(typed))
        // Browsers block an http:// server from a page served over https://.
        fail(`Couldn’t reach ${typed} over https. This page is served over https, so the browser won’t connect to an http address. Use your server’s https address.`);
      else if (IS_WEB) fail(`Couldn’t reach a Jellyfin server at ${typed}. Check the address, and that the server allows this site in its CORS settings.`);
      else fail(`Couldn’t reach a Jellyfin server at ${typed}. Check the address, and that this computer is on the same network.`);
    } finally {
      setBusy('');
    }
  };

  const signIn = async (name: string, password: string, from: string) => {
    setErr('');
    setBusy(from);
    try {
      done.current({ ...(await login(server, name, password)), serverName });
    } catch (e: any) {
      setBusy('');
      fail(e?.message || 'Couldn’t sign in.');
      pwField.current?.select();
    }
  };

  const pick = (u: PublicUser) => {
    // Without a password there's nothing to ask for.
    if (u.HasPassword === false) return void signIn(u.Name, '', u.Id);
    show('user', () => {
      setWho(u);
      setUser(u.Name);
      setPw('');
    });
  };

  const startQuick = async () => {
    setErr('');
    setBusy('quick');
    try {
      const r = await quickConnectStart(server);
      const started = { code: r.Code, secret: r.Secret };
      if (step === 'quick') setQuick(started);
      else show('quick', () => setQuick(started));
    } catch (e: any) {
      fail(e?.status === 401 ? 'Quick Connect is turned off on this server.' : e?.message || 'Couldn’t start Quick Connect.');
    } finally {
      setBusy('');
    }
  };

  const where = <p className="muted login-where">{[serverName, server.replace(/^https?:\/\//, '')].filter(Boolean).join(' · ')}</p>;
  const error = err && (
    <div className="form-error" role="alert">
      {err}
    </div>
  );
  const backTo = (to: Step, label: string) => (
    <button type="button" className="icon-btn login-back" onClick={() => show(to, () => setQuick(null))} aria-label={label} title={label}>
      <BackIcon size={20} />
    </button>
  );
  const quickButton = quickOn && (
    <button type="button" className="btn glass wide" disabled={!!busy} onClick={startQuick}>
      Use Quick Connect
    </button>
  );

  return (
    <div className="login">
      <div className="login-glow" />
      <div className={`login-card ${shake ? 'shake' : ''}`} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(false)}>
        <div className="login-frame" />
        <div className="brand big">
          <span className="brand-dot" />
          Marquee
        </div>
        {step === 'server' && (
          <form onSubmit={connect}>
            <h1>Connect to Jellyfin</h1>
            <p className="muted">Enter your server’s address.</p>
            <input
              autoFocus
              aria-label="Server address"
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="192.168.1.10 or jellyfin.example.com"
              value={server}
              onChange={(e) => setServer(e.target.value)}
            />
            {error}
            <Go busy={busy === 'server'} disabled={!server.trim()} label="Continue" />
          </form>
        )}
        {step === 'who' && (
          <div className="login-step">
            {backTo('server', 'Change Server')}
            <h1>Who’s Watching?</h1>
            {where}
            <div className="login-people">
              {people?.map((u) => (
                <button key={u.Id} className="login-person" disabled={!!busy} onClick={() => pick(u)}>
                  <Avatar server={server} user={u} busy={busy === u.Id} />
                  <span>{u.Name}</span>
                </button>
              ))}
              {!people &&
                [0, 1].map((i) => (
                  <div key={i} className="login-person" aria-hidden="true">
                    <span className="avatar skel" />
                    <span className="skel skel-line" />
                  </div>
                ))}
              <button
                className="login-person"
                disabled={!!busy}
                onClick={() =>
                  show('user', () => {
                    setWho(undefined);
                    setUser('');
                    setPw('');
                  })
                }
              >
                <span className="avatar">
                  <UserIcon size={30} />
                </span>
                <span>Someone Else</span>
              </button>
            </div>
            {error}
            {quickButton}
          </div>
        )}
        {step === 'user' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void signIn(user, pw, 'user');
            }}
          >
            {backTo(people?.length ? 'who' : 'server', people?.length ? 'Back' : 'Change Server')}
            {who && <Avatar server={server} user={who} />}
            <h1>{who ? who.Name : 'Sign In'}</h1>
            {where}
            {relogin?.expired && <div className="notice">Your server signed you out. Sign in again to carry on.</div>}
            {/* With someone picked it's filled in and out of sight, for the password manager. */}
            <input
              className={who ? 'sr-only' : ''}
              tabIndex={who ? -1 : undefined}
              readOnly={!!who}
              autoFocus={!user}
              aria-label="Username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="Username"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
            <div className="field-with-button">
              <input
                ref={pwField}
                key={user && who ? who.Id : 'typed'}
                autoFocus={!!user}
                type={seePw ? 'text' : 'password'}
                aria-label="Password"
                autoComplete="current-password"
                placeholder="Password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={seePw ? 'Hide Password' : 'Show Password'}
                title={seePw ? 'Hide Password' : 'Show Password'}
                aria-pressed={seePw}
                onClick={() => setSeePw((s) => !s)}
              >
                <EyeIcon size={18} off={seePw} />
              </button>
            </div>
            {error}
            <Go busy={busy === 'user'} disabled={!user || !!busy} label="Sign In" />
            {quickButton}
          </form>
        )}
        {step === 'quick' && (
          <div className="login-step">
            {backTo(people?.length ? 'who' : 'user', 'Use a Password')}
            <h1>Quick Connect</h1>
            {where}
            <p>
              On a phone or computer where you’re signed in to Jellyfin, open your user settings, choose <b>Quick Connect</b> and enter this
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
              <button className="btn primary wide" disabled={!!busy} onClick={startQuick}>
                Get a New Code
              </button>
            )}
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

/** The form's button, with a spinner in place of its label while it works. */
function Go({ busy, disabled, label }: { busy: boolean; disabled: boolean; label: string }) {
  return (
    <button className={`btn primary wide ${busy ? 'busy' : ''}`} disabled={disabled || busy} aria-busy={busy}>
      <span>{label}</span>
      {busy && <div className="spinner small dark" role="status" aria-label={`${label}…`} />}
    </button>
  );
}

/** Someone's picture, or their first letter. */
function Avatar({ server, user, busy }: { server: string; user: PublicUser; busy?: boolean }) {
  return (
    <span className="avatar" aria-hidden="true">
      <Img art={userImage(server, user, imageWidth(84))} alt="" fallback={user.Name.slice(0, 1).toUpperCase()} />
      {busy && <span className="spinner" />}
    </span>
  );
}
