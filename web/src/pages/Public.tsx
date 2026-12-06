import { useState } from 'react';
import { api } from '../api';

// Anyone: look up a published result, or verify an admit card's QR code.
export function Public() {
  const [applicationId, setApplicationId] = useState('');
  const [dob, setDob] = useState('');
  const [result, setResult] = useState<any>(null);
  const [token, setToken] = useState(() => new URLSearchParams(location.search).get('verify') ?? '');
  const [card, setCard] = useState<any>(null);
  const [error, setError] = useState('');

  const lookup = async () => {
    setError('');
    setResult(null);
    try {
      setResult(await api(`/results/lookup?applicationId=${encodeURIComponent(applicationId)}&dob=${dob}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const verify = async () => {
    setError('');
    setCard(null);
    try {
      setCard(await api(`/verify/${encodeURIComponent(token.split('/').pop() ?? '')}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <section>
        <h2>Result lookup</h2>
        <div className="row">
          <label>Application id<input value={applicationId} onChange={(e) => setApplicationId(e.target.value)} /></label>
          <label>Date of birth<input type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></label>
          <button onClick={lookup}>Look up</button>
        </div>
        {result && (
          <table><tbody>
            <tr><th>Rank</th><td>{result.rank}</td></tr>
            <tr><th>Normalised marks</th><td>{result.normalised}</td></tr>
            <tr><th>Raw marks</th><td>{result.raw}</td></tr>
            <tr><th>Revision</th><td>{result.revision}</td></tr>
            {result.history?.length > 1 && <tr><th>Earlier revisions</th><td>{result.history.slice(0, -1).map((h: any) => `#${h.revision}: rank ${h.rank} (${h.reason})`).join('; ')}</td></tr>}
          </tbody></table>
        )}
      </section>
      <section>
        <h2>Verify an admit card</h2>
        <div className="row">
          <label>QR code token or link<input value={token} onChange={(e) => setToken(e.target.value)} /></label>
          <button onClick={verify}>Verify</button>
        </div>
        {card && (
          <p className={card.valid ? 'ok' : 'error'}>
            {card.valid ? `VALID: ${card.name}, ${card.centre}, shift ${card.shift}, seat ${card.seatNo} (version ${card.version})` : `NOT VALID: ${card.status}`}
          </p>
        )}
      </section>
      {error && <p className="error">{error}</p>}
    </>
  );
}
