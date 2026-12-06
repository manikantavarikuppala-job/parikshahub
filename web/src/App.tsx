import { useState } from 'react';
import { Admin } from './pages/Admin';
import { Candidate } from './pages/Candidate';
import { Public } from './pages/Public';

const TABS = { candidate: 'Candidate', public: 'Results & verify', admin: 'Admin' } as const;
type Tab = keyof typeof TABS;

export function App() {
  // A scanned admit card QR code opens /?verify=<token>: start on the verify page.
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).has('verify') ? 'public' : 'candidate'));
  return (
    <div className="page">
      <header>
        <h1>ParikshaHub</h1>
        <p className="muted">Saptagiri State Recruitment Board: demo portal</p>
        <nav>
          {(Object.keys(TABS) as Tab[]).map((t) => (
            <button key={t} className={t === tab ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{TABS[t]}</button>
          ))}
        </nav>
      </header>
      <main>
        {tab === 'candidate' && <Candidate />}
        {tab === 'public' && <Public />}
        {tab === 'admin' && <Admin />}
      </main>
    </div>
  );
}
