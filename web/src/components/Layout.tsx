import type { ReactNode } from 'react';
import { navigate, ROUTES, type Route } from '../router';

export function Layout({ route, children }: { route: Route; children: ReactNode }) {
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>P</span>
          <div>
            <strong>ParikshaHub</strong>
            <small>Saptagiri State Recruitment Board</small>
          </div>
        </div>
        <nav className="nav">
          {ROUTES.map((r) => (
            <a key={r.id} href={`#/${r.id}`} className={r.id === route ? 'active' : ''} onClick={(e) => { e.preventDefault(); navigate(r.id); }}>
              {r.label}
            </a>
          ))}
        </nav>
      </header>
      <main className="content">{children}</main>
      <footer className="footer">Demo environment: payments, SMS and email are simulated.</footer>
    </div>
  );
}
