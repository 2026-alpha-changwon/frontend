import { useState } from 'react';
import { stamp } from './model';
import { Feedback, SaveForm, useData } from './serverShared';
import type { Contact } from './useContactHistory';

interface Organization {
  id: string;
  name: string;
  phone?: string | null;
  services: { service_type: string; service_description: string }[];
}

interface Suggestion {
  target_organization_id: string;
  service_type: string;
  question_codes: string[];
  question_ids?: string[];
  reason: string;
  requested_action: string;
  as_of_at: string;
  rule_version: string;
}

function mergeSuggestion(previous: Suggestion, next: Suggestion): Suggestion {
  return {
    ...previous,
    question_codes: [...new Set([...previous.question_codes, ...next.question_codes])],
    reason: [...new Set([previous.reason, next.reason])].join(' · '),
    requested_action: [...new Set([previous.requested_action, next.requested_action])].join(' · ')
  };
}

export function eligibleSuggestions(contact: Contact, organizations: Organization[], suggestions: Suggestion[]) {
  if (contact.detail.result !== 'SUCCESS') return [];

  // 이력과 추천이 서로 다른 양식 버전의 문항 ID 또는 코드를 제공할 수 있다.
  const risks = new Set<string>();
  for (const answer of contact.detail.answers ?? []) {
    if (answer.answer_code !== 'RISK_FOUND') continue;
    if (answer.question_id) risks.add(answer.question_id);
    if (answer.question_code) risks.add(answer.question_code);
  }
  const byService = new Map<string, Suggestion>();
  for (const suggestion of suggestions) {
    const { question_ids, question_codes, target_organization_id, service_type } = suggestion;
    const keys = question_ids?.length ? question_ids : question_codes;
    if (!keys?.length || !keys.every(key => risks.has(key))) continue;
    const available = organizations.some(org => org.id === target_organization_id && org.services.some(service => service.service_type === service_type));
    if (!available) continue;
    const key = JSON.stringify([target_organization_id, service_type]);
    const previous = byService.get(key);
    const next = { ...suggestion, question_codes: question_codes ?? keys };
    byService.set(key, previous ? mergeSuggestion(previous, next) : next);
  }
  return [...byService.values()];
}

interface Selection {
  type: string;
  organizationId: string;
  service: string;
}

function serviceOptions(organizations: Organization[], { type, organizationId, service }: Selection) {
  const labels = new Map<string, string>();
  for (const org of organizations) {
    for (const item of org.services) {
      labels.set(item.service_type, item.service_description || item.service_type);
    }
  }
  const matches = (item: Organization['services'][number]) => !type || item.service_type === type;
  const options = organizations.filter(org => !type || org.services.some(matches));
  const target = options.find(org => org.id === organizationId) ?? options[0];
  const services = target.services.filter(matches);
  const selected = services.find(item => item.service_type === service) ?? services[0];
  return { labels, options, target, services, selected };
}

interface OrganizationList {
  items: Organization[];
  suggestions?: Suggestion[];
}

interface ReferralFormProps {
  path: string;
  contact: Contact;
  done: () => void;
}

export function ReferralForm({ path, contact, done }: ReferralFormProps) {
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<Selection>({ type: '', organizationId: '', service: '' });
  const [reason, setReason] = useState('');
  const [action, setAction] = useState('');
  const url = path + '/referral-organizations?contact_id=' + encodeURIComponent(contact.event_id);
  const { value, error } = useData<OrganizationList>(url, revision);
  if (!value) return <Feedback error={error} retry={() => setRevision(revision + 1)} />;
  if (!value.items.length) return <p>해당 연락 지역에 등록된 연계 기관이 없습니다.</p>;
  const suggestions = eligibleSuggestions(contact, value.items, value.suggestions ?? []);
  const { labels, options, target, services, selected } = serviceOptions(value.items, selection);

  function applySuggestion(suggestion: Suggestion, form: HTMLFormElement | null) {
    if ((reason || action) && !window.confirm('입력한 사유와 조치를 추천 내용으로 바꿀까요?')) return;
    setSelection({
      type: suggestion.service_type,
      organizationId: suggestion.target_organization_id,
      service: suggestion.service_type
    });
    setReason(suggestion.reason);
    setAction(suggestion.requested_action);
    if (form) form.dataset.dirty = 'true';
  }

  function buildRequest(form: FormData) {
    return {
      contact_id: contact.event_id,
      target_organization_id: target.id,
      service_type: form.get('service') || null,
      reason: form.get('reason'),
      requested_action: form.get('action'),
      due_date: form.get('due') || null
    };
  }

  return (
    <SaveForm path={path + '/referrals'} label="내부 데모 연계 요청" done={done} build={buildRequest}>
      {suggestions.length
        ? suggestions.map(s => (
          <div className="notice" key={s.target_organization_id + s.service_type}>
            <b>{value.items.find(o => o.id === s.target_organization_id)?.name} · {labels.get(s.service_type)}</b>
            <p>{s.reason}</p>
            <details>
              <summary>추천 조치와 근거</summary>
              {s.requested_action} · {s.question_codes.join(', ')} · {stamp(s.as_of_at)} · 규칙 {s.rule_version}
            </details>
            <button type="button" className="btn" onClick={e => applySuggestion(s, e.currentTarget.form)}>추천 내용으로 작성</button>
          </div>
        ))
        : <p className="tiny">연결할 추천이 없습니다. 지역에 등록된 기관과 업무를 직접 선택하세요.</p>}
      <div className="form-grid">
        <label className="field">
          업무 유형 필터
          <select
            value={selection.type}
            onChange={e => setSelection({ type: e.target.value, organizationId: '', service: '' })}
          >
            <option value="">전체 업무</option>
            {[...labels].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <label className="field">
          수신 기관
          <select
            value={target.id}
            onChange={e => setSelection({ ...selection, organizationId: e.target.value, service: '' })}
          >
            {options.map(o => <option key={o.id} value={o.id}>{o.name} · {o.phone || '전화번호 미제공'}</option>)}
          </select>
        </label>
      </div>
      <p className="tiny">기관 전화 {target.phone || '미제공'}</p>
      <label className="field">
        연계 업무
        <select
          name="service"
          value={selected?.service_type ?? ''}
          onChange={e => setSelection({ ...selection, service: e.target.value })}
        >
          {!services.length && <option value="">등록 업무 미제공</option>}
          {services.map(s => (
            <option value={s.service_type} key={s.service_type}>{s.service_description || s.service_type}</option>
          ))}
        </select>
      </label>
      <label className="field">
        연계 사유
        <textarea required name="reason" value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      <div className="form-grid">
        <label className="field">
          요청 조치
          <input required name="action" value={action} onChange={e => setAction(e.target.value)} />
        </label>
        <label className="field">희망일<input type="date" name="due" /></label>
      </div>
    </SaveForm>
  );
}
