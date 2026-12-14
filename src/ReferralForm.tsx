import { useState } from 'react';
import { useRecommendations, type ReferralAdvice } from './ContactAdvice';
import { stamp } from './model';
import { Feedback, SaveForm, useData } from './serverShared';
import type { Contact } from './useContactHistory';

interface Organization {
  id: string;
  name: string;
  phone?: string | null;
  services: { service_type: string; service_description: string }[];
}

function mergeSuggestion(previous: ReferralAdvice, next: ReferralAdvice): ReferralAdvice {
  return {
    ...previous,
    question_codes: [...new Set([...previous.question_codes, ...next.question_codes])],
    reason: [...new Set([previous.reason, next.reason])].join(' · '),
    requested_action: [...new Set([previous.requested_action, next.requested_action])].join(' · ')
  };
}

export function eligibleSuggestions(contact: Contact, organizations: Organization[], suggestions: ReferralAdvice[]) {
  if (contact.detail.result !== 'SUCCESS') return [];

  const risks = new Set(contact.detail.answers
    ?.filter(answer => answer.answer_code === 'RISK_FOUND')
    .map(answer => answer.question_code));
  const byService = new Map<string, ReferralAdvice>();
  for (const suggestion of suggestions) {
    const { question_codes, target_organization_id, service_type } = suggestion;
    if (!question_codes.length || !question_codes.every(code => risks.has(code))) continue;
    const available = organizations.some(org => org.id === target_organization_id && org.services.some(service => service.service_type === service_type));
    if (!available) continue;
    const key = JSON.stringify([target_organization_id, service_type]);
    const previous = byService.get(key);
    byService.set(key, previous ? mergeSuggestion(previous, suggestion) : suggestion);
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
  contact_id: string;
}

interface ReferralFormProps {
  clientId: string;
  path: string;
  contact: Contact;
  done: () => void;
}

export function ReferralForm({ clientId, path, contact, done }: ReferralFormProps) {
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<Selection>({ type: '', organizationId: '', service: '' });
  const [reason, setReason] = useState('');
  const [action, setAction] = useState('');
  const url = path + '/referral-organizations?contact_id=' + encodeURIComponent(contact.event_id);
  const { value, error } = useData<OrganizationList>(url, revision);
  const success = contact.detail.result === 'SUCCESS';
  const advice = useRecommendations(clientId, success ? contact.event_id : null);
  if (!value || value.contact_id !== contact.event_id) {
    return <Feedback error={value ? '조회한 기관의 근거 연락이 다릅니다.' : error} retry={() => setRevision(n => n + 1)} />;
  }
  const questionText = (code: string) => contact.detail.answers?.find(a => a.question_code === code)?.question_text || code;
  const manual = advice.value?.manual_question_codes ?? [];
  const manualNotice = manual.length > 0 && <p>담당자가 직접 연계할 항목 · {manual.map(questionText).join(' · ')}</p>;
  const feedback = success && !advice.value && <Feedback error={advice.error} retry={advice.retry} />;
  if (!value.items.length) {
    return <>{feedback}{manualNotice}<p>해당 연락 지역에 등록된 연계 기관이 없습니다.</p></>;
  }
  const suggestions = eligibleSuggestions(contact, value.items, advice.value?.referrals ?? []);
  const { labels, options, target, services, selected } = serviceOptions(value.items, selection);

  function applySuggestion(suggestion: ReferralAdvice, form: HTMLFormElement | null) {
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
      {feedback}
      {manualNotice}
      {suggestions.map(s => (
        <div className="notice" key={s.target_organization_id + s.service_type}>
          <b>{value.items.find(o => o.id === s.target_organization_id)?.name} · {labels.get(s.service_type)}</b>
          <p>{s.reason}</p>
          <details>
            <summary>추천 조치와 근거</summary>
            {s.requested_action} · {s.question_codes.map(questionText).join(', ')}
            <p>{stamp(advice.value?.as_of_at)} 기준 · 규칙 {advice.value?.rule_version}</p>
          </details>
          <button type="button" className="btn" onClick={e => applySuggestion(s, e.currentTarget.form)}>추천 내용으로 작성</button>
        </div>
      ))}
      {!suggestions.length && (!success || advice.value) && (
        <p className="tiny">연결할 추천이 없습니다. 지역에 등록된 기관과 업무를 직접 선택하세요.</p>
      )}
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
