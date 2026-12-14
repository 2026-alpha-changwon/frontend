import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, expiredEvent } from './integration';
import { canLeave, Feedback, useData } from './serverShared';
import { stamp } from './model';
import { assignmentPath, endSession, readSession, startSession, type Session } from './sessionApi';

export type { Session } from './sessionApi';
export const roles = { WORKER: '담당자', ADMIN: '관리자' };

export function pagesFor(role: Session['role'], canProcessReferrals = false) {
  if (role === 'ADMIN') return canProcessReferrals ? ['assignments', 'referrals'] : ['assignments'];
  if (role === 'WORKER') return ['home', 'clients', 'plans', 'referrals', 'regions', 'reports'];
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

export function SessionGate({ children }: { children: (session: Session, logout: () => void) => ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [status, setStatus] = useState<'loading' | 'login' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [rev, refresh] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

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
        const current = await readSession(controller.signal);
        if (controller.signal.aborted) return;
        setSession(current);
        setStatus('ready');
        setError('');
      } catch (e) {
        if (controller.signal.aborted) return;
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
      controller.abort();
      window.removeEventListener(expiredEvent, expire);
    };
  }, [rev]);

  useSessionExpiry(session);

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
      const current = await startSession(data);
      setSession(current);
      setStatus('ready');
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
      await endSession();
      setSession(undefined);
      setStatus('login');
      history.replaceState(null, '', location.pathname + location.search);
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
                  <input required name="login_id" maxLength={128} autoComplete="username" />
                </label>
                <label className="field">
                  비밀번호
                  <input required type="password" name="password" maxLength={256} autoComplete="current-password" />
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
  worker_id: string;
  worker_name: string;
  region_id: string;
  region_name: string;
  assigned_count: number;
}

interface AssignmentData {
  organization_name: string;
  assigned_count: number;
  queried_at: string;
  items: Assignment[];
}

interface AssignmentsProps {
  session?: Session;
  revision: number;
  retry: () => void;
}

export function Assignments({ session, revision, retry }: AssignmentsProps) {
  const [org, setOrg] = useState('');
  const [area, setArea] = useState('');
  const [name, setName] = useState('');
  const path = assignmentPath(session, org, area);
  const { value, error } = useData<AssignmentData>(path, revision);
  const rows = value?.items.filter(a => a.worker_name.includes(name.trim())) ?? [];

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
          <h2>담당자 목록 {value && <small>배정 대상자 {value.assigned_count}명</small>}</h2>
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
            {session && <option value={session.organization.id}>{session.organization.name}</option>}
          </select>
          <select aria-label="행정동" value={area} onChange={e => setArea(e.target.value)}>
            <option value="">전체 행정동</option>
            {session?.regions.map(region => (
              <option key={region.id} value={region.id}>
                {[region.district_name, region.name].filter(Boolean).join(' ')}
              </option>
            ))}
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
        {value
          ? (
            <div className="table-wrap responsive-records">
              <table className="assignment-table">
                <thead><tr><th>기관</th><th>담당자</th><th>행정동</th><th>배정 인원</th></tr></thead>
                <tbody>
                  {rows.map(a => (
                    <tr key={a.worker_id + ':' + a.region_id}>
                      <td data-label="기관">{value.organization_name}</td>
                      <td data-label="담당자">{a.worker_name}</td>
                      <td data-label="행정동">{a.region_name}</td>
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
