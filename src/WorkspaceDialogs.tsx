import { useEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react';
import { LogOut, Search, X } from 'lucide-react';
import { Profile, type DetailTab } from './ServerWorkspace';
import { roles, type Session } from './Session';
import { canLeave, Feedback, type Remote } from './serverShared';
import { stamp, type Client, type Plan } from './model';

export type Overlay = { type: 'profile'; id: string; tab: DetailTab; planId?: string } | { type: 'account' | 'pick' };

interface DialogProps {
  title: string;
  drawer?: boolean;
  notice?: string;
  onClose: () => void;
  children: ReactNode;
}

function Dialog({ title, drawer = false, notice, onClose, children }: DialogProps) {
  const root = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = root.current!;
    const trigger = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    el.showModal();

    return () => {
      el.close();
      document.body.style.overflow = overflow;
      trigger?.focus();
    };
  }, []);

  function close() {
    if (root.current && canLeave(root.current)) onClose();
  }

  function onBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return;
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < left || x > right || y < top || y > bottom) close();
  }

  return (
    <dialog
      ref={root}
      className={drawer ? 'case-dialog drawer' : 'case-dialog modal'}
      aria-label={title}
      onCancel={e => {
        e.preventDefault();
        close();
      }}
      onClick={onBackdropClick}
    >
      <div className={drawer ? 'drawer-head' : 'modal-head'}>
        <h2>{title}</h2>
        <button className="close" aria-label="닫기" autoFocus onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className={drawer ? 'drawer-body' : 'modal-body'}>
        {notice && <p className="notice" role="status">{notice}</p>}{children}
      </div>
    </dialog>
  );
}

function ClientPicker({ clients, open, retry }: { clients: Remote<Client[]>; open: (id: string) => void; retry: () => void }) {
  const [query, setQuery] = useState('');
  const search = query.trim();
  const number = search.toLowerCase();
  const matches = clients.value?.filter(client => client.name.includes(search) || client.client_number.toLowerCase().includes(number));

  return (
    <>
      <label className="field">
        대상자 검색
        <input
          type="search"
          placeholder="이름 또는 대상자 번호"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </label>
      {matches
        ? (
          <div className="result-list">
            {matches.map(c => (
              <button key={c.id} onClick={() => open(c.id)}>
                <strong>{c.name}</strong>
                <span className="tiny">{c.region.name} ({c.client_number})</span>
              </button>
            ))}
            {!matches.length && <div className="empty"><Search size={16} />조건에 맞는 대상자가 없습니다.</div>}
          </div>
        )
        : <Feedback error={clients.error} retry={retry} />}
    </>
  );
}

interface WorkspaceDialogProps {
  overlay: Overlay;
  clients: Remote<Client[]>;
  plans: Remote<Plan[]>;
  session?: Session;
  district: string;
  week: string;
  notice: string;
  revision: number;
  onClose: () => void;
  onPick: (clientId: string) => void;
  onLeave: () => void;
  onSaved: (message: string) => void;
  retry: () => void;
}

export function WorkspaceDialog(props: WorkspaceDialogProps) {
  const {
    overlay,
    clients,
    plans,
    session,
    district,
    week,
    notice,
    revision,
    onClose,
    onPick,
    onLeave,
    onSaved,
    retry
  } = props;

  if (overlay.type === 'profile') {
    const plan = plans.value?.find(item => overlay.planId ? item.plan_id === overlay.planId : item.client_id === overlay.id);

    return (
      <Dialog key={overlay.id} drawer title="대상자 상세" notice={notice} onClose={onClose}>
        <Profile
          week={week}
          id={overlay.id}
          initialTab={overlay.tab}
          linkedPlanId={overlay.planId}
          plan={plan}
          planState={plans}
          rev={revision}
          onSaved={onSaved}
          retry={retry}
        />
      </Dialog>
    );
  }
  if (overlay.type === 'pick') {
    return (
      <Dialog key="pick" title="기록할 대상자 선택" onClose={onClose}>
        <ClientPicker clients={clients} open={onPick} retry={retry} />
      </Dialog>
    );
  }

  return (
    <Dialog title="현재 담당자" onClose={onClose}>
      <div className="login-box">
        {session
          ? (
            <>
              <h3>{session.user.name} · {roles[session.role]}</h3>
              <p>{session.organization.name} · {district}</p>
              {session.expires_at && <p>세션 만료 {stamp(session.expires_at)}</p>}
            </>
          )
          : (
            <>
              <h3>개발 서버 공통 담당자</h3>
              <p>현재 API는 공통 담당자의 배정 범위에서 조회와 저장을 처리합니다. 수신함은 서버에서 지정한 수신 담당자의 요청을 표시합니다.</p>
            </>
          )}
        <button className="btn" onClick={onLeave}>
          <LogOut size={16} />
          {session ? '로그아웃' : '업무 화면 나가기'}
        </button>
      </div>
    </Dialog>
  );
}
