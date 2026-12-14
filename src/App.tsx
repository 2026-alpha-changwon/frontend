import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { WorkspaceShell, navs } from './WorkspaceShell';
import { WorkspaceDialog, type Overlay } from './WorkspaceDialogs';
import { CareHome } from './CareHome';
import { ClientList, PlansPage } from './CaseLists';
import { RegionView } from './RegionView';
import { WeeklyReport } from './WeeklyReport';
import type { DetailTab } from './ServerWorkspace';
import { ReferralsPage } from './ServerServices';
import { Assignments, pagesFor, roles, type Session } from './Session';
import { canLeave, pendingSelector, useCollection, useData } from './serverShared';
import { assignedWorker, assignmentDistrict, monday, type Client, type Dashboard, type Plan } from './model';

function useNavigation(session?: Session) {
  const allowed = pagesFor(session?.role);
  const canOpen = (id: string) => allowed.includes(id) || (!session && id === 'welcome');

  function readPage() {
    const hash = location.hash.slice(1);
    const destination = hash === 'welcome' || navs.some(item => item.id === hash) ? hash : 'home';
    return canOpen(destination) ? destination : allowed[0];
  }

  const [page, setPage] = useState(readPage);
  const [overlay, setOverlay] = useState<Overlay | null>(null);

  function showPage(destination: string) {
    setOverlay(null);
    setPage(destination);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    function followHash() {
      if (canLeave()) {
        showPage(readPage());
      } else {
        history.replaceState(null, '', '#' + page);
      }
    }

    function warnBeforeUnload(event: BeforeUnloadEvent) {
      if (!document.querySelector(pendingSelector)) return;
      event.preventDefault();
      event.returnValue = true;
    }

    window.addEventListener('beforeunload', warnBeforeUnload);
    window.addEventListener('hashchange', followHash);

    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload);
      window.removeEventListener('hashchange', followHash);
    };
  }, [page]);

  function go(destination: string) {
    if (!canLeave() || !canOpen(destination)) return;
    history.pushState(null, '', '#' + destination);
    showPage(destination);
  }

  return { allowed, page, go, overlay, setOverlay };
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <div className="login-page">
      <div className="login-brand">
        <h1>먼저가요, 창원</h1>
        <strong>창원시 복지 사례관리</strong>
        <p>사회복지사를 위한 방문·전화 계획과<br />현장 돌봄 기록을 한곳에서 관리하세요.</p>
      </div>
      <div className="login-form">
        <div className="login-box">
          <h2>돌봄 업무를 시작하세요</h2>
          <p>현재 개발 서버는 공통 담당자의 배정 명단을 제공합니다.</p>
          <button className="account-option" onClick={onStart}>
            <span className="avatar">담</span>
            <strong>공통 담당자로 열기</strong>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}

function referralAccess(session?: Session) {
  if (!session) return 'both';
  return session.role === 'RECEIVER' ? 'inbox' : 'sent';
}

export function App({ session, logout }: { session?: Session; logout?: () => void }) {
  const { allowed, page, go, overlay, setOverlay } = useNavigation(session);
  const [week, setWeek] = useState(() => monday());
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState('');
  const [toast, setToast] = useState('');
  const canReadClients = page !== 'welcome' && allowed.includes('clients');
  const showPlans = ['home', 'clients', 'plans'].includes(page) || overlay?.type === 'profile';
  const clients = useCollection<Client>(canReadClients ? '/clients' : null, revision);
  const plans = useCollection<Plan>(canReadClients && showPlans ? '/plans?week_start=' + week : null, revision);
  const summary = useData<Dashboard>(page === 'home' ? '/dashboard?week_start=' + week : null, revision);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (page === 'welcome') return <Welcome onStart={() => go('home')} />;
  const retry = () => setRevision(current => current + 1);
  const saved = (message: string) => {
    retry();
    setToast(message);
  };
  const open = (id: string, tab: DetailTab = 'summary', planId?: string) => setOverlay({
    type: 'profile',
    id,
    tab,
    planId
  });
  const pick = () => setOverlay({ type: 'pick' });
  const openClients = (value = '') => {
    setFilter(value);
    go('clients');
  };
  const shared = { clients, plans, week, revision, retry, open };
  const district = session
    ? session.regions.map(r => r.name).join(' · ') || session.organization.name
    : assignmentDistrict(clients.value);
  const workerName = session?.user.name ?? assignedWorker(clients.value)?.name;
  const leave = logout ?? (() => go('welcome'));

  return (
    <>
      <WorkspaceShell
        allowed={allowed}
        role={session ? roles[session.role] : '공통 담당자'}
        district={district}
        week={week}
        queriedAt={summary.value?.queried_at ?? clients.meta?.queried_at}
        dataMode={summary.value?.data_mode ?? clients.meta?.data_mode}
        workerName={workerName}
        page={page}
        count={clients.value?.length ?? null}
        inactive={!!overlay}
        onAccount={() => setOverlay({ type: 'account' })}
        onRefresh={() => canLeave() && retry()}
        onLogout={leave}
      >
        {page === 'assignments' && <Assignments revision={revision} retry={retry} />}
        {page === 'home' && (
          <CareHome
            workerName={workerName}
            district={district}
            revision={revision}
            summary={summary}
            clients={clients}
            plans={plans}
            week={week}
            onWeek={setWeek}
            retry={retry}
            onPlans={() => go('plans')}
            onReports={() => go('reports')}
            onClients={openClients}
            onRecord={pick}
            onClient={open}
          />
        )}
        {page === 'clients' && <ClientList key={filter} {...shared} initialFilter={filter} pick={pick} />}
        {page === 'plans' && <PlansPage {...shared} onWeek={setWeek} onSaved={saved} />}
        {page === 'referrals' && (
          <ReferralsPage
            access={referralAccess(session)}
            clients={clients}
            revision={revision}
            retry={retry}
            onClients={() => openClients()}
            onSaved={() => saved('연계 처리 결과를 저장했습니다.')}
          />
        )}
        {page === 'regions' && (
          <RegionView showCases={canReadClients} revision={revision} clients={clients} retry={retry} />
        )}
        {page === 'reports' && (
          <WeeklyReport
            scopes={session?.scopes}
            district={district}
            clients={clients}
            week={week}
            revision={revision}
            retry={retry}
            onWeek={setWeek}
          />
        )}
        <footer className="footer">
          <span>먼저가요, 창원 · 사회복지사 중심 사례관리 플랫폼</span>
          <span>개발 서버 · 가상 사례</span>
        </footer>
      </WorkspaceShell>

      {overlay && (
        <WorkspaceDialog
          overlay={overlay}
          clients={clients}
          plans={plans}
          session={session}
          district={district}
          week={week}
          notice={toast}
          revision={revision}
          onClose={() => setOverlay(null)}
          onPick={id => open(id, 'record')}
          onLeave={leave}
          onSaved={saved}
          retry={retry}
        />
      )}
      {!overlay && (
        <div id="toast" className={toast ? 'show' : ''} role="status" aria-live="polite">{toast}</div>
      )}
    </>
  );
}
