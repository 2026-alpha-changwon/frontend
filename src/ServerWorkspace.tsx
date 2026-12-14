import { useState } from 'react';
import { CalendarCheck2, ClipboardPenLine, History, MapPin, UserRound } from 'lucide-react';
import { CaseFacts, EventDetail } from './CaseEvidence';
import { canLinkPlan } from './ContactConflict';
import { ContactForm, ContactReceipt, type SavedContact } from './ContactForm';
import { LatestCheck, NextCheck } from './ContactAdvice';
import { Review } from './PlanReview';
import { RiskPanel } from './RiskPanel';
import { Benefits, ClientReferrals } from './ServerServices';
import { NearbyResources } from './NearbyResources';
import { clientPath, stamp, type ClientDetail, type HistoryEvent, type Plan } from './model';
import { canLeave, Feedback, Pages, useData, type Remote } from './serverShared';
import type { ContactSheet } from './workspace';

export { GeneratePlans, Review } from './PlanReview';
export { factorWidth } from './RiskPanel';

const tabs = [['summary', '위험·근거'], ['benefits', '혜택 안내'], ['history', '확인 이력'], ['referral', '부서 연계']] as const;

export type DetailTab = typeof tabs[number][0] | 'record' | 'plan';

interface Selection {
  tab: DetailTab;
  target?: string;
  contactId?: string;
}

interface ProfileProps {
  id: string;
  week: string;
  initialTab?: DetailTab;
  plan?: Plan;
  linkedPlanId?: string;
  planState: Remote<Plan[]>;
  rev: number;
  onSaved: (message: string) => void;
  retry: () => void;
}

function ProfileHeader({ client }: { client: ClientDetail }) {
  return (
    <header className="profile-summary">
      <div className="profile-identity">
        <span className="profile-avatar"><UserRound size={28} /></span>
        <div>
          <h2>{client.name}</h2>
          <p><MapPin size={14} />{client.region.name} · {client.client_number}</p>
        </div>
      </div>
      <dl className="profile-dates">
        <div><dt>최근 연락 시도</dt><dd>{stamp(client.last_attempt_at, '이력 없음')}</dd></div>
        <div><dt>최근 성공 확인</dt><dd>{stamp(client.last_success_at, '이력 없음')}</dd></div>
        <div><dt>다음 확인일</dt><dd>{client.next_check_date || '미정'}</dd></div>
      </dl>
    </header>
  );
}

interface HistoryProps {
  clientId: string;
  savedContactId?: string;
  history: Remote<{ items: HistoryEvent[]; total: number }>;
  page: number;
  setPage: (page: number) => void;
  open: (tab: 'benefits' | 'referral', focus?: string, contactId?: string) => void;
  retry: () => void;
}

function ActivityHistory({ history, page, setPage, open, retry, clientId, savedContactId }: HistoryProps) {
  const data = history.value;

  return (
    <section className="profile-card">
      <header className="profile-card-head">
        <h2><History size={19} />통합 이력</h2>
        {data && <span>{data.total}건</span>}
      </header>
      {data
        ? (
          <>
            {data.items.length
              ? data.items.map(event => (
                <EventDetail key={event.event_type + event.event_id} event={event} open={open}>
                  {event.event_type === 'CONTACT' && event.event_id !== savedContactId && (
                    <>
                      <NextCheck clientId={clientId} contactId={event.event_id} />
                      <div className="actions">
                        {event.detail.result === 'SUCCESS' && (
                          <button className="btn" onClick={() => open('benefits', undefined, event.event_id)}>혜택 기록</button>
                        )}
                        <button className="btn" onClick={() => open('referral', undefined, event.event_id)}>부서 연계</button>
                      </div>
                    </>
                  )}
                </EventDetail>
              ))
              : <p className="profile-empty">저장된 확인 이력이 없습니다.</p>}
            {(data.total > 20 || page > 1) && <Pages page={page} total={data.total} set={setPage} />}
          </>
        )
        : <Feedback error={history.error} retry={retry} />}
    </section>
  );
}

interface RecordProps extends Pick<ProfileProps, 'week' | 'linkedPlanId' | 'plan' | 'planState' | 'retry'> {
  sheet: Remote<ContactSheet>;
  client: ClientDetail;
  done: (record: SavedContact, openBenefits: boolean) => void;
}

function RecordEditor({ client, week, sheet, linkedPlanId, planState, plan, done, retry }: RecordProps) {
  if (!sheet.value || linkedPlanId && !planState.value) {
    return <Feedback error={sheet.error || planState.error} retry={retry} />;
  }
  if (linkedPlanId && !canLinkPlan(plan)) {
    return <p role="status">연결할 계획의 상태가 변경되었습니다. 목록에서 다시 확인해 주세요.</p>;
  }

  return (
    <ContactForm
      client={client}
      week={week}
      sheet={sheet.value}
      plan={linkedPlanId ? plan : undefined}
      done={done}
    />
  );
}

interface ReviewProps extends Pick<ProfileProps, 'plan' | 'planState' | 'retry'> {
  done: () => void;
}

function PlanEditor({ plan, planState, retry, done }: ReviewProps) {
  if (!planState.value) return <Feedback error={planState.error} retry={retry} />;
  if (!plan) return <p>선택한 주간에 생성된 계획이 없습니다.</p>;
  if (plan.execution_status === 'CONFIRMED') return <p>확인 완료된 계획입니다.</p>;
  return <Review p={plan} done={done} retry={retry} />;
}

export function Profile({
  id,
  week,
  initialTab = 'summary',
  plan,
  linkedPlanId,
  planState,
  rev,
  onSaved,
  retry
}: ProfileProps) {
  const [{ tab, target, contactId }, select] = useState<Selection>({ tab: initialTab });
  const [page, setPage] = useState(1);
  const [receipt, setReceipt] = useState<SavedContact>();
  const path = clientPath(id);
  const detail = useData<ClientDetail>(path, rev);
  const history = useData<{
    items: HistoryEvent[];
    total: number;
  }>(tab === 'history' ? path + '/history?page=' + page : null, rev);
  const sheet = useData<ContactSheet>(tab === 'record' ? path + '/contact-form' : null, rev);

  function change(next: DetailTab, focus?: string, contact?: string) {
    if (canLeave()) select({ tab: next, target: focus, contactId: contact });
  }

  function finishContact(record: SavedContact, openBenefits: boolean) {
    setReceipt(record);
    select(openBenefits
      ? { tab: 'benefits', contactId: record.contact_id }
      : { tab: 'history' });
    setPage(1);
    onSaved('현장 기록을 저장했습니다.');
  }

  function finishReview() {
    select({ tab: 'summary' });
    onSaved('계획 검토 결과를 저장했습니다.');
  }

  const saved = receipt && (
    <ContactReceipt
      key={receipt.contact_id}
      clientId={id}
      saved={receipt}
      open={next => change(next, undefined, receipt.contact_id)}
    />
  );
  const client = detail.value;
  if (!client) return <>{saved}<Feedback error={detail.error} retry={retry} /></>;
  const showSavedAdvice = receipt && (tab === 'history' || tab === 'benefits' && contactId === receipt.contact_id);
  const serviceKey = (contactId ?? '') + (target ?? '');

  return (
    <section className="client-profile">
      <div className="profile-top">
        <ProfileHeader client={client} />
        <div className="profile-card profile-actions">
          <button className="btn primary" aria-pressed={tab === 'record'} onClick={() => change('record')}>
            <ClipboardPenLine size={18} />
            현장 기록 작성
          </button>
          <button className="btn" aria-pressed={tab === 'plan'} onClick={() => change('plan')}>
            <CalendarCheck2 size={18} />
            계획 검토
          </button>
        </div>
      </div>
      {saved}
      <div className="tabs" role="group" aria-label="대상자 상세 항목">
        {tabs.map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={tab === key ? 'active' : ''}
            aria-pressed={tab === key}
            onClick={() => change(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {showSavedAdvice && <NextCheck key={receipt.contact_id} clientId={id} contactId={receipt.contact_id} />}
      {tab === 'summary' && (
        <>
          <div className="profile-overview">
            <RiskPanel id={id} onSaved={() => onSaved('위험점수 재계산을 요청했습니다.')} />
            <section className="profile-card profile-notes">
              <h2>확인할 근거</h2>
              {client.risk.summary.length
                ? <ul>{client.risk.summary.map((reason, i) => <li key={i}>{reason}</li>)}</ul>
                : <p>제공된 근거가 없습니다.</p>}
            </section>
          </div>
          {client.last_attempt_at && <LatestCheck clientId={id} />}
          <CaseFacts d={client} />
          <NearbyResources clientId={id} revision={rev} />
        </>
      )}
      {tab === 'benefits' && (
        <Benefits
          key={serviceKey}
          path={path}
          focus={target}
          initialContact={contactId}
          saved={receipt?.contact_id === contactId ? receipt : undefined}
          onSaved={() => onSaved('혜택 지원 행동을 저장했습니다.')}
        />
      )}
      {tab === 'referral' && (
        <ClientReferrals
          clientId={id}
          key={serviceKey}
          path={path}
          focus={target}
          initialContact={contactId}
          onSaved={() => onSaved('연계 요청을 저장했습니다.')}
        />
      )}
      {tab === 'history' && (
        <ActivityHistory
          history={history}
          page={page}
          setPage={setPage}
          open={change}
          retry={retry}
          clientId={id}
          savedContactId={receipt?.contact_id}
        />
      )}
      {tab === 'record' && (
        <section className="profile-card profile-record">
          <header className="profile-card-head">
            <h2><ClipboardPenLine size={19} />현장 기록</h2>
          </header>
          <RecordEditor
            client={client}
            week={week}
            sheet={sheet}
            linkedPlanId={linkedPlanId}
            planState={planState}
            plan={plan}
            retry={retry}
            done={finishContact}
          />
        </section>
      )}
      {tab === 'plan' && (
        <section className="profile-card">
          <PlanEditor planState={planState} plan={plan} retry={retry} done={finishReview} />
        </section>
      )}
    </section>
  );
}
