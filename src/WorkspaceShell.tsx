import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CalendarDays, ChevronDown, FileText, HandHeart, HeartHandshake,
  LayoutDashboard, LogOut, MapPin, Menu, RefreshCw, Users, X, Building2
} from 'lucide-react';
import { stamp, weekLabel } from './model';

export const navs = [
  { id: 'home', name: '내 업무', icon: LayoutDashboard },
  { id: 'clients', name: '대상자 관리', compact: '대상자', icon: Users },
  { id: 'plans', name: '방문·전화 계획', compact: '방문·전화', icon: CalendarDays },
  { id: 'referrals', name: '부서 연계', icon: HeartHandshake },
  { id: 'regions', name: '지역 현황', icon: MapPin },
  { id: 'reports', name: '주간 보고', icon: FileText },
  { id: 'assignments', name: '담당자 배정', compact: '담당 배정', icon: Building2 }
];

interface Props {
  week: string;
  allowed: string[];
  role: string;
  queriedAt?: string;
  dataMode?: string;
  workerName?: string;
  district: string;
  page: string;
  count: number | null;
  inactive: boolean;
  onAccount: () => void;
  onRefresh: () => void;
  onLogout: () => void;
  children: ReactNode;
}

export function WorkspaceShell({
  allowed,
  role,
  week,
  queriedAt,
  dataMode,
  district,
  workerName,
  page,
  count,
  inactive,
  onAccount,
  onRefresh,
  onLogout,
  children
}: Props) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(false);
    // 메뉴를 닫아 본문의 inert가 해제된 뒤에 초점을 돌려준다.
    requestAnimationFrame(() => opener.current?.focus());
  };

  useEffect(() => {
    setOpen(false);
  }, [page]);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab') return;
      const items = sidebar.current?.querySelectorAll<HTMLElement>('a,button');
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const bp = window.matchMedia('(max-width: 60rem)');
    const resize = () => {
      if (!bp.matches) setOpen(false);
    };
    bp.addEventListener('change', resize);
    document.addEventListener('keydown', keydown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      bp.removeEventListener('change', resize);
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const link = ({ id, name, compact, icon: Icon }: typeof navs[number]) => (
    <a
      key={id}
      href={'#' + id}
      title={name}
      aria-label={id === 'clients' && count !== null ? name + ', ' + count + '명' : name}
      aria-current={page === id ? 'page' : undefined}
      onClick={() => setOpen(false)}
    >
      <Icon size={21} aria-hidden="true" />
      <span className="nav-label">{name}</span>
      {compact && <span className="nav-short">{compact}</span>}
      {id === 'clients' && count !== null && <small>{count}</small>}
    </a>
  );

  return (
    <div className="shell" inert={inactive || undefined}>
      <a
        className="skip"
        href="#workspace-content"
        onClick={e => {
          e.preventDefault();
          document.getElementById('workspace-content')?.focus();
        }}
      >
        본문으로 이동
      </a>
      {open && <div className="nav-scrim" onClick={close} />}
      <aside
        id="workspace-nav"
        className={'sidebar' + (open ? ' open' : '')}
        ref={sidebar}
        aria-label="업무 메뉴"
        role={open ? 'dialog' : undefined}
        aria-modal={open || undefined}
      >
        <div className="brand-row">
          <a className="brand" aria-label="먼저가요 창원, 업무 홈" href={'#' + allowed[0]} onClick={() => setOpen(false)}>
            <span className="brandmark"><HandHeart size={28} strokeWidth={1.9} /></span>
            <span className="brand-name">
              <strong>먼저가요<span className="brand-period">.</span></strong>
              <small>창원 복지 사례관리</small>
            </span>
          </a>
          <button ref={closeButton} className="rail-close icon-button" aria-label="메뉴 닫기" onClick={close}>
            <X />
          </button>
        </div>
        <nav className="nav" aria-label="주 메뉴">
          {[navs.slice(0, 4), navs.slice(4)].map((section, i) => {
            const items = section.filter(n => allowed.includes(n.id));

            return items.length
              ? (
                <div key={i}>
                  <p>{i ? allowed.includes('assignments') ? '통계 · 관리' : '통계 · 보고' : '사례관리'}</p>
                  {items.map(link)}
                </div>
              )
              : null;
          })}
        </nav>
        <div className="rail-foot">
          <div className="team">
            <Building2 size={20} />
            <div><strong>{role}</strong><small>{district}</small></div>
          </div>
          <button title="서버 데이터 새로고침" aria-label="서버 데이터 새로고침" onClick={() => {
            setOpen(false);
            onRefresh();
          }}>
            <RefreshCw size={19} />
            <span>서버 데이터 새로고침</span>
          </button>
        </div>
      </aside>
      <div className="main" inert={open || undefined}>
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            ref={opener}
            aria-controls="workspace-nav"
            aria-expanded={open}
            aria-label="업무 메뉴 열기"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </button>
          <div className="crumb">
            <a href={'#' + allowed[0]} aria-label="먼저가요 창원, 업무 홈">
              먼저가요<span className="brand-period">.</span>
            </a>
            <span>창원 복지 사례관리</span>
            {page !== 'home' && <strong>{navs.find(n => n.id === page)?.name}</strong>}
          </div>
          <div className="top-actions">
            <span className="demo-pill">가상 사례{dataMode === 'DEMO' && <span> (DEMO)</span>}</span>
            <button className="userbtn" aria-label={`현재 담당자 정보, ${workerName || '공통'} ${role}`} onClick={onAccount}>
              <span className="avatar" aria-hidden="true">{workerName?.slice(0, 1) || '담'}</span>
              <strong>{workerName || (role === '공통 담당자' ? '공통 담당자' : role)}<span>{workerName ? role : district}</span></strong>
              <ChevronDown size={14} />
            </button>
            <button
              className="icon-button logout"
              aria-label="업무 화면 나가기"
              title="업무 화면 나가기"
              onClick={onLogout}
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>
        <main
          className={page === 'home' ? 'content' : 'content work-page'}
          data-page={page === 'home' ? undefined : page}
          id="workspace-content"
          tabIndex={-1}
        >
          {page !== 'home' && (
            <div className="context-line">
              <div><span>{district}</span>{page !== 'plans' && <b>{weekLabel(week)}</b>}</div>
              {queriedAt && <div>명단 조회 <time dateTime={queriedAt}>{stamp(queriedAt)} (한국 시간)</time></div>}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
