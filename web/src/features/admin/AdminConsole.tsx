import { useMemo, useState } from 'react';
import { adminApi } from '../../api/admin';
import { authApi } from '../../api/auth';
import type { Session } from '../../api/types';
import { Alert, Button, Card, Field, Input } from '../../components/ui';
import { useAction } from '../../hooks/useAction';
import { useSession } from '../../hooks/useSession';
import { AllocationPanel } from './AllocationPanel';
import { Overview } from './Overview';
import { NotificationsPanel } from './NotificationsPanel';
import { PublishPanel } from './PublishPanel';
import { ScoringPanel } from './ScoringPanel';

function StaffLogin({ onLogin }: { onLogin: (s: Session) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Demo@12345');
  const { busy, feedback, run } = useAction();
  const login = () => run(async () => {
    const r = await authApi.staffLogin(username, password);
    if (r.user.role !== 'admin') throw new Error('This console is for the admin role');
    onLogin({ token: r.token, role: r.user.role });
  });
  return (
    <div className="narrow">
      <Card title="Staff login">
        <Field label="Username"><Input value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button busy={busy} onClick={login}>Log in</Button>
        <p className="muted small">Demo account: admin / Demo@12345</p>
        <Alert feedback={feedback} />
      </Card>
    </div>
  );
}

export function AdminConsole() {
  const { session, login, logout } = useSession('admin');
  const api = useMemo(() => (session ? adminApi(session.token) : null), [session]);
  const [version, setVersion] = useState(0); // bump to refresh the overview after an action
  if (!session || !api) return <StaffLogin onLogin={login} />;
  const changed = () => setVersion((v) => v + 1);
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Exam control room</h1>
        <Button variant="secondary" onClick={logout}>Log out</Button>
      </div>
      <Overview api={api} version={version} />
      <div className="grid-2">
        <AllocationPanel api={api} onChange={changed} />
        <ScoringPanel api={api} onChange={changed} />
        <PublishPanel api={api} onChange={changed} />
        <NotificationsPanel api={api} />
      </div>
    </div>
  );
}
