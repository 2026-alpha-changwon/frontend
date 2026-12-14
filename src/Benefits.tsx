import { useState } from 'react';
import { label, linkLabel } from './CaseEvidence';
import type { SavedContact } from './ContactForm';
import { benefitLink } from './integration';
import { channelLabels, localTime, stamp } from './model';
import { canLeave, Feedback, SaveForm, useData } from './serverShared';
import { useContactHistory, type Contact } from './useContactHistory';

interface Guidance {
  benefit_version_id: string;
  criteria_text: string;
  application_method: string;
  application_start_rule: string | null;
  required_documents: string[] | null;
  proxy_conditions: string | null;
  proxy_allowed: boolean | null;
  support_target: string;
  unverified_conditions: string[];
  source_url: string;
  rule_version: string;
  source_status?: string;
  reviewed_at?: string | null;
  reference_date?: string | null;
}

interface Screening {
  status: string;
  reason: string;
  missing_conditions: string[];
  application_start_date?: string | null;
  evaluated_on?: string;
  age?: number | null;
  stale?: boolean;
  income_standard_year?: number;
  income_check_status?: string;
  application_timing?: {
    age_threshold_month: string;
    earliest_application_on: string;
    reaches_age_next_month: boolean;
    status: 'OPEN' | 'UPCOMING';
  } | null;
}

interface Jurisdiction {
  status: 'RESOLVED' | 'AMBIGUOUS' | 'UNKNOWN';
  administrative_dongs?: { code: string; name: string }[];
  source_url?: string;
  reference_date?: string;
}

interface BenefitSummary {
  benefit_id: string;
  name: string;
  precheck_status?: string;
}

interface Candidate extends BenefitSummary, Screening {
  guidance: Guidance;
}

interface Benefit extends BenefitSummary {
  version: number;
  is_active: boolean;
  first_discovered_at: string | null;
  support_status: string;
  receipt_status: string;
  receipt_verified_at?: string | null;
  receipt_verified_by?: string | null;
  receipt_evidence?: string | null;
  allowed_actions?: string[];
  guidance: Guidance | null;
  current_screening: Screening | null;
  screening: Screening | null;
  action_history: {
    action_id: string;
    action: string;
    contact_id?: string | null;
    contact_link_status?: string;
    reason?: string | null;
    occurred_at: string;
  }[];
}

type BenefitEntry = Benefit | Candidate;

interface BenefitList {
  items: Benefit[];
  available_guidance: Candidate[];
  jurisdiction?: Jurisdiction;
}

interface LinkOption {
  id: string;
  at: string;
  channel: Contact['detail']['channel'];
}

const stages = ['GUIDED', 'DOCUMENTS_PREPARED', 'APPLICATION_ASSISTED', 'APPLIED'];

function supportActions(entry: BenefitEntry) {
  const linked = 'version' in entry;
  if (linked && (!entry.is_active || entry.receipt_status === 'CONFIRMED')) return [];
  const actions: string[] = [];
  if (!linked || !entry.first_discovered_at) actions.push('DISCOVERED');
  const status = linked ? entry.support_status : 'NEEDS_REVIEW';

  if (status === 'DEFERRED') {
    actions.push('RESUMED');
  } else {
    // 저장된 단계 코드와 행동 코드가 다른 서류 준비 단계를 맞춘다.
    const stage = status === 'DOCUMENTS_PREPARING' ? 'DOCUMENTS_PREPARED' : status;
    actions.push(...stages.slice(stages.indexOf(stage) + 1), 'DEFERRED');
  }
  actions.push('RECEIPT_VERIFIED');
  const allowed = linked ? entry.allowed_actions : undefined;
  return allowed ? actions.filter(action => allowed.includes(action)) : actions;
}

function BenefitInfo({ entry }: { entry: BenefitEntry }) {
  const guidance = entry.guidance;
  const screening = 'version' in entry ? entry.current_screening ?? entry.screening : entry;
  const timing = screening?.application_timing;

  return (
    <>
      <dl className="benefit-info">
        {entry.precheck_status && (
          <div>
            <dt>사전 확인</dt>
            <dd>
              {label(entry.precheck_status)} {screening?.stale && ' · 이전 판정'} {screening?.evaluated_on && ' · ' + screening.evaluated_on + ' 기준'}
            </dd>
          </div>
        )}
        {timing && (
          <div>
            <dt>신청 가능 시기</dt>
            <dd>
              {timing.reaches_age_next_month && '다음 달 기준 연령 도달 · '}{label(timing.status)}
              <br />
              최초 신청 가능일 {timing.earliest_application_on} · 연령 기준월 {timing.age_threshold_month.slice(0, 7)}
            </dd>
          </div>
        )}
        {screening?.income_check_status && (
          <div>
            <dt>소득 확인</dt>
            <dd>
              {screening.income_standard_year && screening.income_standard_year + '년 · '}
              {label(screening.income_check_status)}
            </dd>
          </div>
        )}
        {screening && (
          <div>
            <dt>확인 근거</dt>
            <dd>
              {label(screening.status)} · {screening.reason} {screening.missing_conditions?.length > 0 && <small> · 누락 조건 {screening.missing_conditions.join(' · ')}</small>}
              {screening.application_start_date && <p>신청 가능일 {screening.application_start_date}</p>}
            </dd>
          </div>
        )}
        {guidance && (
          <>
            <div>
              <dt>자료 기준</dt>
              <dd>
                규칙 {guidance.rule_version || '미제공'} ({label(guidance.source_status)})
                <br />
                검토일 {stamp(guidance.reviewed_at)}<br />자료 기준일 {stamp(guidance.reference_date)}
              </dd>
            </div>
            {guidance.unverified_conditions?.length > 0 && <div><dt>추가 확인</dt><dd>{guidance.unverified_conditions.join(' · ')}</dd></div>}
            <div><dt>지원 대상</dt><dd>{guidance.support_target} · {guidance.criteria_text}</dd></div>
            <div>
              <dt>신청·상담 방법</dt>
              <dd>{guidance.application_method} {guidance.application_start_rule}</dd>
            </div>
            <div><dt>준비 서류</dt><dd>{guidance.required_documents?.join(', ') || '미확인'}</dd></div>
            <div>
              <dt>대리 신청</dt>
              <dd>
                {guidance.proxy_allowed === null ? '미확인' : guidance.proxy_allowed ? '가능' : '불가'} {guidance.proxy_conditions}
              </dd>
            </div>
          </>
        )}
      </dl>
      {guidance && /^https?:\/\//i.test(guidance.source_url) && (
        <a className="source-link" href={guidance.source_url} target="_blank" rel="noreferrer">안내 출처 확인 ↗</a>
      )}
    </>
  );
}

function receiptEvidence(form: FormData) {
  return {
    receipt_evidence: form.get('evidence'),
    receipt_verified_at: new Date(form.get('at') + '+09:00').toISOString()
  };
}

export function actionBody(entry: BenefitEntry, action: string, form: FormData) {
  const reason = form.get('reason');

  return {
    action,
    ...benefitLink(form),
    expected_version: 'version' in entry ? entry.version : null,
    benefit_version_id: entry.guidance?.benefit_version_id ?? null,
    ...(reason && { reason }),
    ...(action === 'RECEIPT_VERIFIED' && { receipt_status: form.get('receipt'), ...receiptEvidence(form) }),
    ...(action === 'RECEIPT_CORRECTED' && { receipt_status: 'NOT_RECEIVING', ...receiptEvidence(form) })
  };
}

interface BenefitCardProps {
  entry: BenefitEntry;
  path: string;
  done: () => void;
  contacts?: LinkOption[];
  initial?: string;
  reload?: () => void;
}

function ContactSelect({ contacts, initial }: Pick<BenefitCardProps, 'contacts' | 'initial'>) {
  return (
    <label className="field">
      관련 현장 기록
      <select name="contact_id" defaultValue={initial || ''}>
        <option value="">별도 상담 (연락 연결 안 함)</option>
        {contacts?.map(c => (
          <option value={c.id} key={c.id}>{stamp(c.at)} · {channelLabels[c.channel]} 확인 완료</option>
        ))}
      </select>
    </label>
  );
}

function reloadButton(reload?: () => void) {
  return reload && <button type="button" className="btn" onClick={reload}>최신 혜택 정보 불러오기</button>;
}

function ReceiptCorrection({ entry, path, done, contacts, initial, reload }: BenefitCardProps & { entry: Benefit }) {
  if (!entry.is_active || entry.allowed_actions && !entry.allowed_actions.includes('RECEIPT_CORRECTED')) return null;

  return (
    <details>
      <summary>기관 확인 내용을 정정해야 할 때</summary>
      <SaveForm
        path={path}
        label="미수급으로 정정 기록"
        done={done}
        build={form => actionBody(entry, 'RECEIPT_CORRECTED', form)}
        conflict={() => reloadButton(reload)}
      >
        <ContactSelect contacts={contacts} initial={initial} />
        <label className="field">정정 사유<input name="reason" required /></label>
        <label className="field">기관 재확인 근거<input name="evidence" required /></label>
        <label className="field">
          재확인 일시 (한국 시간)
          <input
            type="datetime-local"
            name="at"
            min={entry.receipt_verified_at ? localTime(new Date(entry.receipt_verified_at)) : undefined}
            max={localTime(new Date())}
            required
          />
        </label>
        <label className="crisis-check">
          <input type="checkbox" required />
          기관에서 미수급 사실을 다시 확인했습니다.
        </label>
      </SaveForm>
    </details>
  );
}

export function BenefitCard({ entry, path, done, contacts, initial, reload }: BenefitCardProps) {
  const [chosen, choose] = useState('');
  const linked = 'version' in entry;
  const locked = linked && entry.receipt_status === 'CONFIRMED';
  const status = linked ? entry.support_status : entry.status;
  const actions = supportActions(entry);
  const action = actions.includes(chosen) ? chosen : actions[0];
  const actionPath = path + '/' + encodeURIComponent(entry.benefit_id) + '/actions';

  return (
    <article className="benefit-card">
      <div className="benefit-head">
        <h3>{entry.name}</h3>
        <span className="badge blue">{label(status)}</span>
      </div>
      <BenefitInfo entry={entry} />
      {linked && (
        <>
          <p>수급 상태 · {locked ? '수급 중' : label(entry.receipt_status)}</p>
          {(entry.receipt_evidence || locked) && <p>확인 근거 · {entry.receipt_evidence || '미제공'} · {stamp(entry.receipt_verified_at)}</p>}
          {locked && (
            <>
              <p className="notice">기관에서 수급을 확인한 혜택입니다. 일반 지원 단계에서는 수급 상태를 변경할 수 없습니다.</p>
              <ReceiptCorrection entry={entry} path={actionPath} done={done} contacts={contacts} initial={initial} reload={reload} />
            </>
          )}
          {entry.action_history.map(event => (
            <p className="service-event" key={event.action_id}>
              {stamp(event.occurred_at)} <b>{label(event.action)}</b><br />{linkLabel(event.contact_id, event.contact_link_status)} {event.reason}
            </p>
          ))}
        </>
      )}
      {actions.length > 0 && (
        <SaveForm
          path={actionPath}
          label="지원 행동 저장"
          done={done}
          build={form => actionBody(entry, action, form)}
          conflict={() => reloadButton(reload)}
        >
          <ContactSelect contacts={contacts} initial={initial} />
          <label className="field">
            지원 행동
            <select value={action} onChange={e => choose(e.target.value)}>
              {actions.map(a => <option key={a} value={a}>{label(a)}</option>)}
            </select>
          </label>
          <label className="field">
            사유
            <input name="reason" required={action === 'DEFERRED'} />
          </label>
          {action === 'RECEIPT_VERIFIED' && (
            <>
              <label className="field">
                수급 여부
                <select name="receipt">
                  <option value="CONFIRMED">수급 확인</option>
                  <option value="NOT_RECEIVING">미수급</option>
                </select>
              </label>
              <label className="field">확인 근거<input name="evidence" required /></label>
              <label className="field">
                확인 일시 (한국 시간)
                <input
                  type="datetime-local"
                  name="at"
                  min={linked && entry.receipt_verified_at ? localTime(new Date(entry.receipt_verified_at)) : undefined}
                  max={localTime(new Date())}
                  required
                />
              </label>
            </>
          )}
        </SaveForm>
      )}
    </article>
  );
}

export function contactOptions(history: Contact[], saved?: SavedContact): LinkOption[] {
  const contacts = history.filter(contact => contact.detail.result === 'SUCCESS').map(contact => ({
    id: contact.event_id,
    at: contact.occurred_at,
    channel: contact.detail.channel
  }));

  // 새 기록은 저장 직후 이력 조회에 아직 나타나지 않을 수 있다.
  if (saved?.result === 'SUCCESS' && !contacts.some(contact => contact.id === saved.contact_id)) {
    contacts.unshift({ id: saved.contact_id, channel: saved.channel, at: saved.occurred_at });
  }
  return contacts;
}

function combineBenefits({ items, available_guidance }: BenefitList): BenefitEntry[] {
  const linked = new Set(items.map(item => item.benefit_id));
  return [...items, ...available_guidance.filter(item => !linked.has(item.benefit_id))];
}

interface BenefitsProps {
  path: string;
  onSaved: () => void;
  focus?: string;
  saved?: SavedContact;
  initialContact?: string;
}

export function Benefits({ path, onSaved, focus, saved, initialContact }: BenefitsProps) {
  const [revision, setRevision] = useState(0);
  const [showAll, setAll] = useState(false);
  const url = path + '/benefits';
  const { value, error } = useData<BenefitList>(url, revision);
  const history = useContactHistory(path, revision);
  const options = history.value && contactOptions(history.value, saved);
  const initial = initialContact ?? saved?.contact_id;
  const missingContact = initial && options && !options.some(contact => contact.id === initial);
  const reload = () => {
    if (canLeave()) setRevision(n => n + 1);
  };
  const jurisdiction = value?.jurisdiction;
  const entries = value && combineBenefits(value);
  const visible = focus && !showAll ? entries?.filter(entry => entry.benefit_id === focus) : entries;

  return (
    <section className="profile-card profile-benefits">
      <h2>개인별 복지혜택</h2>
      <p className="tiny">사전 확인 결과입니다. 신청 전 제도별 요건을 확인하세요.</p>
      {jurisdiction && (
        <div className="notice">
          관할 행정동 · {jurisdiction.administrative_dongs?.map(d => d.name).join(', ') || '미확인'}
          {jurisdiction.status !== 'RESOLVED' && ' · 관할 확인 필요'} · {jurisdiction.reference_date || '기준일 미제공'}
          {jurisdiction.source_url && /^https?:\/\//i.test(jurisdiction.source_url) && (
            <a className="source-link" href={jurisdiction.source_url} target="_blank" rel="noreferrer"> 관할 출처 ↗</a>
          )}
        </div>
      )}
      {focus && !showAll && <button className="btn" onClick={() => setAll(true)}>모든 혜택 보기</button>}
      {visible && options && !missingContact
        ? (
          <>
            {visible.map(b => (
              <BenefitCard
                key={b.benefit_id}
                entry={b}
                path={url}
                done={onSaved}
                contacts={options}
                initial={initial}
                reload={reload}
              />
            ))}
            {!visible.length && <p>확인 가능한 혜택이 없습니다.</p>}
          </>
        )
        : <Feedback error={missingContact ? '선택한 성공 연락을 확인할 수 없습니다.' : error || history.error} retry={reload} />}
    </section>
  );
}
