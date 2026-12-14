import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SessionGate } from './Session';
import './styles.css';
import './work-page.css';
import './server-workspace.css';
import './integration.css';
import './case-lists.css';
import './public-access.css';
import './reports.css';

const root = document.getElementById('root')!;

createRoot(root).render(<StrictMode>
  <SessionGate>
    {(session, logout) => <App key={session?.user.id} session={session} logout={logout} />}
  </SessionGate>
</StrictMode>);
