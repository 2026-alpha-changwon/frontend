import { useEffect, useState } from 'react';
import { WorkspaceShell } from './WorkspaceShell';
import { WorkspaceDialog, type Overlay } from './WorkspaceDialogs';
import { CareHome } from './CareHome';
import { ClientList, PlansPage } from './CaseLists';
import { RegionView } from './RegionView';
import { WeeklyReport } from './WeeklyReport';
import type { DetailTab } from './ServerWorkspace';
import { ReferralsPage } from './ServerServices';
import { Assignments, pagesFor, roles, type Session } from './Session';
import { canLeave, pendingSelector, useCollection, useData } from './serverShared';
import { routes } from './integration';
import type { RegionList } from './regionData';
import { monday, type Client, type Dashboard, type Plan } from './model';

function useNavigation(session: Session) {
  const allowed = pagesFor(session.role, session.can_process_referrals);
  const canOpen = (id: string) => allowed.includes(id);

  function readPage() {
    const hash = location.hash.slice(1);
    return canOpen(hash) ? hash : allowed[0];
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

export function referralAccess(session: Session) {
  if (!session.can_process_referrals) return 'sent';
  return session.role === 'ADMIN' ? 'inbox' : 'both';
}

export function pilotOptions(list: RegionList | undefined, session: Session) {
  if (!list) return undefined;
  const allowed = new Map(session.regions.map(region => [region.id, region]));
  return list.items.flatMap(region => {
    if (!region.region_id || !region.pilot) return [];
    const area = allowed.get(region.region_id);
    return area ? [{ id: area.id, name: region.name, district_name: area.district_name ?? '' }] : [];
  });
}

export function App({ session, logout }: { session: Session; logout: () => void }) {
  const { allowed, page, go, overlay, setOverlay } = useNavigation(session);
  const [week, setWeek] = useState(() => monday());
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState('');
  const [toast, setToast] = useState('');
  const canReadClients = allowed.includes('clients');
  const showRegionFilters = page === 'clients' || page === 'plans';
  const pilot = useData<RegionList>(showRegionFilters ? routes.pilotRegions : null, revision);
  const showPlans = ['home', 'clients', 'plans'].includes(page) || overlay?.type === 'profile';
  const clients = useCollection<Client>(canReadClients ? '/clients' : null, revision);
  const plans = useCollection<Plan>(canReadClients && showPlans ? '/plans?week_start=' + week : null, revision);
  const summary = useData<Dashboard>(page === 'home' ? '/dashboard?week_start=' + week : null, revision);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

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
  const shared = { clients, plans, week, revision, retry, open, pilotRegions: pilotOptions(pilot.value, session) };
  const district = session.regions.map(r => r.name).join(' · ') || session.organization.name;
  const workerName = session.user.name;

  return (
    <>
      <WorkspaceShell
        allowed={allowed}
        role={roles[session.role]}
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
        onLogout={logout}
      >
        {page === 'assignments' && <Assignments session={session} revision={revision} retry={retry} />}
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
        {pilot.error && <div className="connection-state" role="alert">
          <p>시범 지역 목록을 가져오지 못했습니다. 배정된 대상자의 지역을 표시합니다.</p>
          <button type="button" className="btn" onClick={retry}>다시 불러오기</button>
        </div>}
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
          onLeave={logout}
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
