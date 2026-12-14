import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, expiredEvent, features, routes } from './integration';
import { canLeave, Feedback, request, useData } from './serverShared';
import { stamp, type Worker } from './model';

export const roles = { WORKER: '담당자', ADMIN: '관리자', RECEIVER: '연계 처리자' };

export interface Session {
  user: Worker;
  role: keyof typeof roles;
  organization: Worker;
  regions: Worker[];
  scopes?: Worker[];
  expires_at?: string;
}

export function pagesFor(role?: Session['role'], weekly = features.weekly) {
  if (role === 'ADMIN') return ['assignments', 'regions', ...(weekly ? ['reports'] : [])];
  if (role === 'RECEIVER') return ['referrals'];
  if (role === 'WORKER' || role === undefined) return ['home', 'clients', 'plans', 'referrals', 'regions', 'reports'];
  return [];
}

const MAX_TIMEOUT_MS = 2_147_483_647;

function useSessionExpiry(session?: Session) {
  useEffect(() => {
    if (!session?.expires_at) return;
    const until = Date.parse(session.expires_at) - Date.now();
    if (!Number.isFinite(until)) return;
    let timer: number;

    function schedule(ms: number) {
      if (ms <= 0) {
        window.dispatchEvent(new Event(expiredEvent));
        return;
      }
      const wait = Math.min(ms, MAX_TIMEOUT_MS);
      timer = window.setTimeout(() => schedule(ms - wait), wait);
    }

    schedule(until);
    return () => clearTimeout(timer);
  }, [session]);
}

export function SessionGate({ children }: { children: (session?: Session, logout?: () => void) => ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [status, setStatus] = useState<'loading' | 'login' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [rev, refresh] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!features.auth) return;
    const controller = new AbortController();
    let disposed = false;

    function expire() {
      controller.abort();
      setSession(undefined);
      setStatus('login');
      setBusy(false);
      setError('세션이 만료되었습니다. 다시 로그인해 주세요.');
    }

    window.addEventListener(expiredEvent, expire);

    async function load() {
      try {
        const current = await request<Session>(routes.session, undefined, controller.signal);
        if (controller.signal.aborted) return;
        if (!current.user?.id || !Object.hasOwn(roles, current.role) || !current.organization || !Array.isArray(current.regions)) throw new Error('계정 권한과 소속 정보를 확인할 수 없습니다.');
        setSession(current);
        setStatus('ready');
        setError('');
      } catch (e) {
        if (disposed) return;
        if (e instanceof ApiError && e.status === 401) {
          setStatus('login');
          setError('');
        } else {
          setStatus('error');
          setError(e instanceof Error ? e.message : '세션 조회 실패');
        }
      }
    }

    queueMicrotask(() => {
      if (!controller.signal.aborted) void load();
    });

    return () => {
      disposed = true;
      controller.abort();
      window.removeEventListener(expiredEvent, expire);
    };
  }, [rev]);

  useSessionExpiry(session);
  if (!features.auth) return children();

  function retry() {
    setStatus('loading');
    setError('');
    refresh(n => n + 1);
  }

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError('');

    try {
      await request(routes.login, { username: data.get('username'), password: data.get('password') });
      retry();
    } catch (e) {
      setError(e instanceof Error ? e.message : '로그인 실패');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (busy || !canLeave()) return;
    setBusy(true);
    setError('');

    try {
      await request(routes.logout, undefined, undefined, 'POST');
      setSession(undefined);
      setStatus('login');
      history.replaceState(null, '', '#welcome');
    } catch (e) {
      setError(e instanceof Error ? e.message : '로그아웃 실패');
    } finally {
      setBusy(false);
    }
  }

  if (status === 'ready' && session) return (
    <>
      {error && <p className="session-error" role="alert">{error}</p>}
      <div inert={busy || undefined}>{children(session, logout)}</div>
    </>
  );

  return (
    <div className="login-page">
      <div className="login-brand">
        <h1>먼저가요, 창원</h1>
        <strong>창원시 복지 사례관리</strong>
        <p>소속 기관과 업무에 맞는 배정 범위를 확인합니다.</p>
      </div>
      <div className="login-form">
        <div className="login-box">
          <h2>업무 계정 로그인</h2>
          {status === 'login'
            ? (
              <form className="record-fields" onSubmit={login}>
                <label className="field">
                  아이디
                  <input required name="username" autoComplete="username" />
                </label>
                <label className="field">
                  비밀번호
                  <input required type="password" name="password" autoComplete="current-password" />
                </label>
                {error && <p role="alert">{error}</p>}
                <button className="btn primary" disabled={busy}>{busy ? '인증 중…' : '로그인'}</button>
              </form>
            )
            : <Feedback error={error} retry={retry} />}
        </div>
      </div>
    </div>
  );
}

interface Assignment {
  worker: Worker;
  organization: Worker;
  region: Worker;
  assigned_count: number | null;
}

export function Assignments({ revision, retry }: { revision: number; retry: () => void }) {
  const { value, error } = useData<{ items: Assignment[]; queried_at: string }>(routes.assignments, revision);
  const [org, setOrg] = useState('');
  const [area, setArea] = useState('');
  const [name, setName] = useState('');
  const organizations = new Map(value?.items.map(a => [a.organization.id, a.organization.name]));
  const allowed = value?.items.filter(a => !org || a.organization.id === org);
  const regions = new Map(allowed?.map(a => [a.region.id, a.region.name]));
  const rows = allowed?.filter(a => (!area || a.region.id === area) && a.worker.name.includes(name.trim()));

  return (
    <>
      <div className="page-title">
        <div>
          <h1>기관별 담당자 배정</h1>
          <p className="subtitle">조회 권한이 있는 기관과 행정동의 배정 인원입니다.</p>
        </div>
      </div>
      <section className="panel assignment-panel">
        <div className="panel-head">
          <h2>담당자 목록</h2>
          {value && <small>조회 <time dateTime={value.queried_at}>{stamp(value.queried_at)}</time></small>}
        </div>
        <div className="toolbar assignment-filters">
          <select
            aria-label="기관"
            value={org}
            onChange={e => {
              setOrg(e.target.value);
              setArea('');
            }}
          >
            <option value="">전체 기관</option>
            {[...organizations].map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
          <select aria-label="행정동" value={area} onChange={e => setArea(e.target.value)}>
            <option value="">전체 행정동</option>
            {[...regions].map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
          <input
            className="input"
            type="search"
            aria-label="담당자 이름"
            placeholder="담당자 이름"
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </div>
        {rows
          ? (
            <div className="table-wrap responsive-records">
              <table className="assignment-table">
                <thead><tr><th>기관</th><th>담당자</th><th>행정동</th><th>배정 인원</th></tr></thead>
                <tbody>
                  {rows.map(a => (
                    <tr key={[a.worker.id, a.organization.id, a.region.id].join('-')}>
                      <td data-label="기관">{a.organization.name}</td>
                      <td data-label="담당자">{a.worker.name}</td>
                      <td data-label="행정동">{a.region.name}</td>
                      <td data-label="배정 인원">{a.assigned_count == null ? '미제공' : a.assigned_count + '명'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <p className="empty">해당 범위에 배정된 담당자가 없습니다.</p>}
            </div>
          )
          : <div className="panel-body"><Feedback error={error} retry={retry} /></div>}
      </section>
    </>
  );
}
