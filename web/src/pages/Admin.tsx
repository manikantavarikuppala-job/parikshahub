import { useState } from 'react';
import { api, loadSession, saveSession, type Session } from '../api';

// Admin console: demand, allocation runs, admit card stats, scoring, normalisation, publication.
export function Admin() {
  const [session, setSession] = useState<Session | null>(() => loadSession('admin'));
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Demo@12345');
  const [output, setOutput] = useState<{ title: string; data: unknown } | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState('1');
  const [minutes, setMinutes] = useState('1');
  const [reason, setReason] = useState('');
  const [centre, setCentre] = useState('');

  const call = async (title: string, path: string, method = 'GET', body?: unknown) => {
    setError('');
    try {
      setOutput({ title, data: await api(path, { method, body, token: session!.token }) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!session) {
    const login = async () => {
      setError('');
      try {
        const r = await api('/auth/staff/login', { method: 'POST', body: { username, password } });
        const s = { token: r.token, role: r.user.role };
        saveSession('admin', s);
        setSession(s);
      } catch (e) {
        setError((e as Error).message);
      }
    };
    return (
      <section>
        <h2>Staff login</h2>
        <div className="row">
          <label>Username<input value={username} onChange={(e) => setUsername(e.target.value)} /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button onClick={login}>Log in</button>
        </div>
        {error && <p className="error">{error}</p>}
      </section>
    );
  }

  const publishAt = () => new Date(Date.now() + Number(minutes) * 60_000).toISOString();
  return (
    <>
      <section>
        <div className="row">
          <h2 style={{ margin: 0 }}>Allocation</h2>
          <button className="secondary" onClick={() => { saveSession('admin', null); setSession(null); }}>Log out</button>
        </div>
        <div className="row">
          <button onClick={() => call('Demand vs capacity', '/allocation/demand')}>Demand report</button>
          <button onClick={() => call('Commit run', '/allocation/runs', 'POST', { mode: 'commit' })}>Commit allocation</button>
          <button className="secondary" onClick={() => call('Verify run', '/allocation/runs', 'POST', { mode: 'verify' })}>Verify (re-run)</button>
        </div>
        <div className="row">
          <label>Centre id (e.g. D03C01)<input value={centre} onChange={(e) => setCentre(e.target.value)} /></label>
          <button className="secondary" onClick={() => call(`Cancel ${centre}`, `/allocation/centres/${encodeURIComponent(centre)}/cancel`, 'POST')}>Cancel centre</button>
        </div>
      </section>
      <section>
        <h2>Admit cards and scoring</h2>
        <div className="row">
          <button onClick={() => call('Admit card stats', '/admit-cards/stats')}>Card stats</button>
          <button onClick={() => call('Scoring status', '/scores/status')}>Scoring status</button>
          <button onClick={() => call('Review queue', '/scores/review')}>Review queue</button>
          <button onClick={() => call('Normalise', '/scores/normalise', 'POST')}>Normalise</button>
        </div>
      </section>
      <section>
        <h2>Publish results</h2>
        <div className="row">
          <label>Revision<input value={revision} onChange={(e) => setRevision(e.target.value)} size={4} /></label>
          <label>Goes live in (minutes)<input value={minutes} onChange={(e) => setMinutes(e.target.value)} size={4} /></label>
          <label>Reason (corrections)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button onClick={() => call('Publish', '/results/publications', 'POST', { revision: Number(revision), publishAt: publishAt(), ...(reason ? { reason } : {}) })}>Schedule</button>
          <button className="secondary" onClick={() => call('Results status', '/results/status')}>Status</button>
        </div>
      </section>
      {error && <p className="error">{error}</p>}
      {output && (
        <section>
          <h2>{output.title}</h2>
          <pre>{JSON.stringify(output.data, null, 2)}</pre>
        </section>
      )}
    </>
  );
}
