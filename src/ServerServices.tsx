import { Fragment, useState } from 'react';
import { label } from './CaseEvidence';
import { stamp, type Client, type Referral, type Worker } from './model';
import { ReferralForm } from './ReferralForm';
import { canLeave, Feedback, Pages, SaveForm, useData, useResource, type Remote } from './serverShared';
import { useContactHistory } from './useContactHistory';
import { readSentReferrals } from './workspace';

export { BenefitCard, Benefits } from './Benefits';
export { eligibleSuggestions } from './ReferralForm';

interface ReferralDetails extends Referral {
  events: {
    event_id: string;
    actor?: Worker;
    to_status: string;
    occurred_at: string;
    reason: string | null;
    result: string | null;
  }[];
}

const statuses = ['REQUESTED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED'];

function nextStatuses(status: string) {
  switch (status) {
    case 'REQUESTED':
      return ['IN_PROGRESS', 'REJECTED'];
    case 'IN_PROGRESS':
      return ['COMPLETED', 'REJECTED'];
    default:
      return [];
  }
}

function statusTone(status: string) {
  if (status === 'COMPLETED') return 'low';
  if (status === 'REJECTED') return 'high';
  return 'blue';
}

export function referralStatusBody(version: number, status: string, note: string) {
  const text = note.trim();
  if (status !== 'IN_PROGRESS' && !text) throw new Error('처리 결과 또는 반려 사유를 입력하세요.');
  return {
    expected_version: version,
    status,
    ...(text && (status === 'IN_PROGRESS' ? { reason: text } : { result: text }))
  };
}

function ReferralDetail({ id, inbox, done }: { id: string; inbox: boolean; done: () => void }) {
  const [revision, setRevision] = useState(0);
  const [choice, setChoice] = useState('');
  const url = '/referrals/' + encodeURIComponent(id);
  const { value: referral, error } = useData<ReferralDetails>(url, revision);
  if (!referral) return <Feedback error={error} retry={() => setRevision(revision + 1)} />;
  if (!referral.demo) return <p>가상 연계 요청만 표시합니다.</p>;
  const transitions = nextStatuses(referral.status);
  const status = transitions.includes(choice) ? choice : transitions[0];

  return (
    <div className="service-detail">
      <p>요청 사유 · {referral.reason}</p>
      <p>요청 조치 · {referral.requested_action}</p>
      {referral.events.map(event => (
        <p className="service-event" key={event.event_id}>
          {stamp(event.occurred_at)} · {event.actor?.name || '담당자 미확인'} · {label(event.to_status)} {event.reason} {event.result}
        </p>
      ))}
      {inbox && transitions.length > 0 && (
        <SaveForm
          path={url + '/status'}
          label="처리 결과 저장"
          done={done}
          build={f => referralStatusBody(referral.version, status, String(f.get('note') || ''))}
          conflict={() => (
            <button type="button" className="btn" onClick={() => {
              if (canLeave()) setRevision(n => n + 1);
            }}>최신 처리 상태 불러오기</button>
          )}
        >
          <label className="field">
            처리 상태
            <select value={status} onChange={e => setChoice(e.target.value)}>
              {transitions.map(v => <option value={v} key={v}>{label(v)}</option>)}
            </select>
          </label>
          <label className="field">
            {status === 'IN_PROGRESS' ? '진행 사유 (선택)' : status === 'COMPLETED' ? '처리 결과' : '반려 사유'}
            <textarea required={status !== 'IN_PROGRESS'} name="note" />
          </label>
        </SaveForm>
      )}
    </div>
  );
}

function ReferralTable({ rows, inbox, onSaved }: { rows: Referral[]; inbox: boolean; onSaved: () => void }) {
  const [expandedId, setExpandedId] = useState('');

  function toggle(id: string) {
    if (canLeave()) setExpandedId(expandedId === id ? '' : id);
  }

  return (
    <div className="table-wrap referral-list">
      <table className="referral-table">
        <thead>
          <tr>
            {['대상자', '기관 / 조치', '요청 일시 / 희망일', '상태', '처리'].map(h => <th key={h}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(referral => (
            <Fragment key={referral.referral_id}>
              <tr className="referral-entry">
                <td><strong>{referral.client_name}</strong></td>
                <td>
                  {inbox ? referral.source_organization.name : referral.target_organization.name}
                  <small className="score">{referral.requested_action}</small>
                </td>
                <td>
                  {stamp(referral.requested_at)}
                  <small className="score">희망 {referral.due_date || '미정'}</small>
                </td>
                <td>
                  <span className={'badge ' + statusTone(referral.status)}>{label(referral.status)}</span>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn"
                    aria-expanded={expandedId === referral.referral_id}
                    onClick={() => toggle(referral.referral_id)}
                  >
                    {inbox ? '상세 및 처리' : '상세'}
                  </button>
                </td>
              </tr>
              {expandedId === referral.referral_id && (
                <tr>
                  <td colSpan={5}>
                    <ReferralDetail
                      key={referral.referral_id + '-' + referral.version}
                      id={expandedId}
                      inbox={inbox}
                      done={onSaved}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {!rows.length && <div className="empty">등록된 연계 요청이 없습니다.</div>}
    </div>
  );
}

interface ReferralPage {
  items: Referral[];
  total: number;
}

function ReferralList({ url, inbox = false, onSaved }: { url: string; inbox?: boolean; onSaved: () => void }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState('');
  const query = '?page=' + page + (filter ? '&status=' + filter : '');
  const { value, error } = useData<ReferralPage>(url + query, revision);
  const refresh = () => setRevision(n => n + 1);

  function changeFilter(status: string) {
    if (!canLeave()) return;
    setFilter(status);
    setPage(1);
  }

  return (
    <>
      {inbox && (
        <div className="toolbar">
          <select aria-label="수신 요청 상태" value={filter} onChange={e => changeFilter(e.target.value)}>
            <option value="">전체 상태</option>
            {statuses.map(status => <option key={status} value={status}>{label(status)}</option>)}
          </select>
        </div>
      )}
      {value
        ? (
          <>
            <ReferralTable
              rows={value.items}
              inbox={inbox}
              onSaved={() => {
                refresh();
                onSaved();
              }}
            />
            <div className="table-footer">
              <span>전체 {value.total}건</span>
              {(value.total > 20 || page > 1) && <Pages page={page} total={value.total} set={n => canLeave() && setPage(n)} />}
            </div>
          </>
        )
        : (
          <div className={inbox ? 'panel-body' : undefined}>
            <Feedback error={error} retry={refresh} />
          </div>
        )}
    </>
  );
}

type Mailbox = 'sent' | 'inbox';

interface ReferralsPageProps {
  access?: Mailbox | 'both';
  clients: Remote<Client[]>;
  revision: number;
  retry: () => void;
  onClients: () => void;
  onSaved: () => void;
}

export function ReferralsPage({ clients, revision, retry, onClients, onSaved, access = 'both' }: ReferralsPageProps) {
  const [view, setView] = useState<Mailbox>(access === 'inbox' ? 'inbox' : 'sent');
  const roster = clients.value;
  const sent = useResource<Referral[]>(view === 'sent' && roster ? 'sent-' + revision : null, signal => readSentReferrals(roster ?? [], signal));

  return (
    <>
      <div className="page-title">
        <div>
          <h1>부서 연계</h1>
          <p className="subtitle">요청·진행·완료·반려 상태와 다음 조치를 확인하세요.</p>
        </div>
        {access !== 'inbox' && <button className="btn primary" onClick={onClients}>연계할 대상자 찾기</button>}
      </div>
      <section className="panel referral-panel">
        <div className="panel-head">
          <div>
            <h2>연계 요청 {view === 'sent' && sent.value && <small>{sent.value.length}건</small>}</h2>
            <p>개발 서버의 가상 기관 간 요청입니다. {view === 'inbox' ? '수신 기관에 배정된 요청만 표시합니다.' : '대상자 상세에서 현장 기록을 선택해 연계할 수 있습니다.'}</p>
          </div>
          {access === 'both' && (
            <div className="tabs" role="group" aria-label="연계 요청 구분">
              <button
                aria-pressed={view === 'sent'}
                className={view === 'sent' ? 'active' : ''}
                onClick={() => canLeave() && setView('sent')}
              >
                보낸 요청
              </button>
              <button
                aria-pressed={view === 'inbox'}
                className={view === 'inbox' ? 'active' : ''}
                onClick={() => setView('inbox')}
              >
                수신함
              </button>
            </div>
          )}
        </div>
        {view === 'inbox'
          ? <ReferralList key={revision} url="/referrals/inbox" inbox onSaved={onSaved} />
          : sent.value
            ? <ReferralTable rows={sent.value} inbox={false} onSaved={onSaved} />
            : (
              <div className="panel-body">
                <Feedback error={clients.error || sent.error} retry={retry} />
              </div>
            )}
      </section>
    </>
  );
}

interface ClientReferralsProps {
  clientId: string;
  path: string;
  onSaved: () => void;
  focus?: string;
  initialContact?: string;
}

export function ClientReferrals({ clientId, path, onSaved, focus, initialContact }: ClientReferralsProps) {
  const [contactId, setContactId] = useState(initialContact || '');
  const [revision, setRevision] = useState(0);
  const { value, error } = useContactHistory(path, revision);
  const selected = value?.find(event => event.event_id === contactId);
  const refresh = () => setRevision(revision + 1);

  return (
    <section className="profile-card profile-referrals">
      <h2>대상자 부서 연계</h2>
      {focus
        ? <ReferralDetail id={focus} inbox={false} done={onSaved} />
        : <ReferralList url={path + '/referrals'} onSaved={onSaved} />}
      <h3>현장 기록으로 연계 요청</h3>
      {value
        ? (
          <>
            <label className="field">
              근거 연락
              <select
                value={selected?.event_id ?? ''}
                onChange={e => canLeave() && setContactId(e.target.value)}
              >
                <option value="">연락 기록 선택</option>
                {value.map(e => (
                  <option key={e.event_id} value={e.event_id}>{stamp(e.occurred_at)} · {e.summary}</option>
                ))}
              </select>
            </label>
            {!value.length && <p>현장 기록 저장 후 기관을 선택할 수 있습니다.</p>}
            {contactId && !selected && <button className="btn" onClick={() => refresh()}>저장한 기록 다시 조회</button>}
            {selected && <ReferralForm key={contactId} clientId={clientId} path={path} contact={selected} done={onSaved} />}
          </>
        )
        : <Feedback error={error} retry={() => refresh()} />}
    </section>
  );
}
