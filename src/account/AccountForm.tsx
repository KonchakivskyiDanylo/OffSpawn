import { useId, useState } from 'react';
import { checkName, NAME_MAX } from '@/games/deep-cut/names';
import { enter, type Entry } from './client';
import { checkPassword, PASSWORD_MAX, PASSWORD_MIN } from './rules';

const SUBMIT: Record<Entry, string> = { signup: 'Create account', login: 'Log in', recover: 'Set new password' };

/**
 * Create an account, log in, or get back in with the recovery code — one form,
 * so it can sit on `/account` and under a finished Deep Cut dive alike.
 */
export function AccountForm({ first = 'signup' }: { first?: Entry }) {
  const id = useId();
  const [way, setWay] = useState<Entry>(first);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ code: string; done: () => void } | null>(null);

  if (made) return <RecoveryCode {...made} />;

  const submit = async () => {
    // Only a new name or password has rules to meet; an old one is right or wrong.
    if (way === 'signup') {
      const checked = checkName(name);
      if ('error' in checked) return setError(checked.error);
    }
    const weak = way === 'login' ? null : checkPassword(password);
    if (weak) return setError(weak);
    setBusy(true);
    setError(null);
    const got = await enter(way, { name, password, ...(way === 'recover' ? { code } : {}) });
    setBusy(false);
    if ('error' in got) return setError(got.error);
    if (got.code) setMade({ code: got.code, done: got.done });
    else got.done();
  };

  const go = (to: Entry, label: string) => (
    <button
      type="button"
      className="link-btn"
      onClick={() => {
        setWay(to);
        setError(null);
      }}
    >
      {label}
    </button>
  );

  return (
    <form
      className="stack-sm"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={`${id}-name`}>
        <span className="field-label">Nickname</span>
      </label>
      <input
        id={`${id}-name`}
        className="input"
        value={name}
        maxLength={NAME_MAX}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        onChange={(event) => setName(event.target.value)}
      />
      {way === 'signup' ? <p className="tiny muted account-hint">Everyone sees it on the leaderboard, so don’t use your real name.</p> : null}

      {way === 'recover' ? (
        <>
          <label htmlFor={`${id}-code`}>
            <span className="field-label">Recovery code</span>
          </label>
          <input
            id={`${id}-code`}
            className="input"
            value={code}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            onChange={(event) => setCode(event.target.value)}
          />
        </>
      ) : null}

      <label htmlFor={`${id}-password`}>
        <span className="field-label">{way === 'recover' ? 'New password' : 'Password'}</span>
      </label>
      <input
        id={`${id}-password`}
        className="input"
        type="password"
        value={password}
        maxLength={PASSWORD_MAX}
        autoComplete={way === 'login' ? 'current-password' : 'new-password'}
        required
        onChange={(event) => setPassword(event.target.value)}
      />
      {way === 'login' ? null : <p className="tiny muted account-hint">At least {PASSWORD_MIN} characters.</p>}

      {error ? (
        <p className="small" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
          {error}
        </p>
      ) : null}

      <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
        {busy ? 'One moment…' : SUBMIT[way]}
      </button>
      <p className="small muted account-ways">
        {way === 'signup' ? null : go('signup', 'Create an account')}
        {way === 'login' ? null : go('login', way === 'signup' ? 'I have an account' : 'Log in')}
        {way === 'login' ? go('recover', 'Forgot your password?') : null}
      </p>
    </form>
  );
}

/** Shown once, after signing up or using the last one: there is no email to send a reset to. */
function RecoveryCode({ code, done }: { code: string; done: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack-sm" role="status">
      <strong>Save your recovery code</strong>
      <p className="small" style={{ margin: 0 }}>
        It is the only way back in if you forget your password, and it is shown just this once.
      </p>
      <code className="account-code">{code}</code>
      <div className="row">
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {})}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="btn btn--primary" onClick={done}>
          I saved it
        </button>
      </div>
    </div>
  );
}
