import { useCallback, useEffect, useState } from 'react';
import { api, download, loadSession, saveSession, type Session } from '../api';

// Candidate journey: register or log in with OTPs -> fill the form -> photo -> submit -> pay ->
// admit card -> result. In this demo the SMS/email simulator returns the codes so anyone can try it.

type Status = { kind: 'ok' | 'error'; text: string } | null;

function Message({ status }: { status: Status }) {
  return status ? <p className={status.kind}>{status.text}</p> : null;
}

function useAction() {
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setStatus(null);
    try {
      const ok = await fn();
      if (ok) setStatus({ kind: 'ok', text: ok });
    } catch (err) {
      setStatus({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return { status, busy, run };
}

function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [sent, setSent] = useState(false);
  const { status, busy, run } = useAction();

  const start = () => run(async () => {
    const r = await api(mode === 'register' ? '/auth/register/start' : '/auth/login/start', { method: 'POST', body: mode === 'register' ? { phone, email } : { phone } });
    setSent(true);
    if (r.demoCodes) {
      setPhoneOtp(r.demoCodes.phone ?? '');
      setEmailOtp(r.demoCodes.email ?? '');
      return 'Demo: the SMS/email simulator filled in the codes for you.';
    }
    return 'Codes sent.';
  });
  const verify = () => run(async () => {
    const r = mode === 'register'
      ? await api('/auth/register/verify', { method: 'POST', body: { phone, email, phoneOtp, emailOtp } })
      : await api('/auth/login/verify', { method: 'POST', body: { phone, otp: phoneOtp } });
    onLogin({ token: r.token, role: r.user.role });
  });

  return (
    <section>
      <h2>{mode === 'register' ? 'Register' : 'Log in'}</h2>
      <div className="row">
        <button className={mode === 'register' ? '' : 'secondary'} onClick={() => { setMode('register'); setSent(false); }}>Register</button>
        <button className={mode === 'login' ? '' : 'secondary'} onClick={() => { setMode('login'); setSent(false); }}>Log in</button>
      </div>
      <div className="row">
        <label>Mobile<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" /></label>
        {mode === 'register' && <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>}
        <button disabled={busy} onClick={start}>Send code{mode === 'register' ? 's' : ''}</button>
      </div>
      {sent && (
        <div className="row">
          <label>SMS code<input value={phoneOtp} onChange={(e) => setPhoneOtp(e.target.value)} /></label>
          {mode === 'register' && <label>Email code<input value={emailOtp} onChange={(e) => setEmailOtp(e.target.value)} /></label>}
          <button disabled={busy} onClick={verify}>Verify</button>
        </div>
      )}
      <Message status={status} />
    </section>
  );
}

const DISTRICTS = Array.from({ length: 30 }, (_, i) => i + 1);

function ApplicationForm({ token, app, reload }: { token: string; app: any; reload: () => void }) {
  const [name, setName] = useState(app.name ?? '');
  const [dob, setDob] = useState(app.dob ? String(app.dob).slice(0, 10) : '');
  const [districts, setDistricts] = useState<number[]>(app.districts?.length === 3 ? app.districts : [1, 2, 3]);
  const [accessibility, setAccessibility] = useState<boolean>(app.needsAccessibility);
  const [scribe, setScribe] = useState<boolean>(app.needsScribe);
  const [waiver, setWaiver] = useState<boolean>(app.feeWaiver);
  const { status, busy, run } = useAction();

  const save = () => run(async () => {
    await api('/applications/me', { method: 'PUT', token, body: { name, dob, districts, needsAccessibility: accessibility, needsScribe: scribe, feeWaiver: waiver } });
    reload();
    return 'Saved.';
  });
  const photo = (file: File | undefined) => file && run(async () => {
    await api('/applications/me/photo', { method: 'PUT', token, file });
    reload();
    return 'Photo uploaded.';
  });
  const submit = () => run(async () => {
    await api('/applications/me/submit', { method: 'POST', token });
    reload();
    return 'Submitted.';
  });

  return (
    <section>
      <h2>Application form <span className="badge">{app.status}</span></h2>
      <div className="row">
        <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Date of birth<input type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></label>
      </div>
      <div className="row">
        {[0, 1, 2].map((i) => (
          <label key={i}>District choice {i + 1}
            <select value={districts[i]} onChange={(e) => setDistricts(districts.map((d, j) => (j === i ? Number(e.target.value) : d)))}>
              {DISTRICTS.map((d) => <option key={d} value={d}>District {d}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="row">
        <label><span><input type="checkbox" checked={accessibility} onChange={(e) => setAccessibility(e.target.checked)} /> Needs ground-floor seat</span></label>
        <label><span><input type="checkbox" checked={scribe} onChange={(e) => setScribe(e.target.checked)} /> Needs a scribe</span></label>
        <label><span><input type="checkbox" checked={waiver} onChange={(e) => setWaiver(e.target.checked)} /> Eligible for fee waiver</span></label>
      </div>
      <div className="row">
        <button disabled={busy} onClick={save}>Save</button>
        <label>Photo (JPEG/PNG, max 500 KB)<input type="file" accept="image/jpeg,image/png" onChange={(e) => photo(e.target.files?.[0])} /></label>
        <span className="muted">{app.photoVersion ? `Photo version ${app.photoVersion}` : 'No photo yet'}</span>
      </div>
      <button disabled={busy} onClick={submit}>Submit application</button>
      <Message status={status} />
    </section>
  );
}

function Dashboard({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const [app, setApp] = useState<any>(null);
  const [card, setCard] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [checkout, setCheckout] = useState<string | null>(null);
  const { status, busy, run } = useAction();
  const token = session.token;

  const reload = useCallback(() => {
    api('/applications/me', { token }).then(setApp).catch(() => onLogout());
    api('/admit-cards/me', { token }).then(setCard).catch(() => setCard(null));
    api('/results/me', { token }).then(setResult).catch((e) => setResult({ message: (e as Error).message }));
  }, [token, onLogout]);
  useEffect(reload, [reload]);

  const pay = () => run(async () => {
    const order = await api('/applications/me/pay', { method: 'POST', token });
    setCheckout(order.checkoutUrl);
    return 'Order created: complete the payment in the checkout window, then refresh.';
  });

  if (!app) return <section>Loading…</section>;
  return (
    <>
      <section>
        <div className="row">
          <h2 style={{ margin: 0 }}>My application <span className="badge">{app.status}</span></h2>
          <button className="secondary" onClick={reload}>Refresh</button>
          <button className="secondary" onClick={onLogout}>Log out</button>
        </div>
        <p className="muted">Application id: {app.id}</p>
        {app.status === 'SUBMITTED' && (
          <div className="row">
            <button disabled={busy} onClick={pay}>Pay fee (Rs 500)</button>
            {checkout && <a href={checkout} target="_blank" rel="noreferrer">Open checkout</a>}
          </div>
        )}
        <Message status={status} />
      </section>
      {app.status === 'DRAFT' && <ApplicationForm token={token} app={app} reload={reload} />}
      <section>
        <h2>Admit card <span className="badge">{card?.status ?? '-'}</span></h2>
        {card?.status === 'READY' || card?.status === 'QUEUED' ? (
          <>
            <p>{card.centre} · shift {card.shift} · seat {card.seatNo} · version {card.version}</p>
            {card.download && <button onClick={() => download('/admit-cards/me/pdf', token).catch((e) => alert(e.message))}>Download PDF</button>}
            {card.status === 'QUEUED' && <p className="muted">Your card is being prepared. Check again shortly.</p>}
          </>
        ) : <p className="muted">Available after seats are allocated.</p>}
      </section>
      <section>
        <h2>Result</h2>
        {result?.rank ? (
          <table><tbody>
            <tr><th>Rank</th><td>{result.rank}</td></tr>
            <tr><th>Normalised marks</th><td>{result.normalised}</td></tr>
            <tr><th>Raw marks</th><td>{result.raw}</td></tr>
            <tr><th>Revision</th><td>{result.revision}</td></tr>
          </tbody></table>
        ) : <p className="muted">{result?.message ?? 'Not published yet.'}</p>}
      </section>
    </>
  );
}

export function Candidate() {
  const [session, setSession] = useState<Session | null>(() => loadSession('candidate'));
  const login = (s: Session) => {
    saveSession('candidate', s);
    setSession(s);
  };
  const logout = useCallback(() => {
    saveSession('candidate', null);
    setSession(null);
  }, []);
  return session ? <Dashboard session={session} onLogout={logout} /> : <Login onLogin={login} />;
}
