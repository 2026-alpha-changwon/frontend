import { useCallback, useEffect, useState } from 'react';
import { routes } from './integration';
import { clientPath, stamp } from './model';
import { Feedback, useData } from './serverShared';
import type { Contact } from './useContactHistory';

export interface ReferralAdvice {
  target_organization_id: string;
  organization_name: string;
  service_type: string;
  service_description: string;
  question_codes: string[];
  reason: string;
  requested_action: string;
}

interface Recommendations {
  contact_id: string;
  occurred_at: string;
  next_check_date: string;
  as_of_at: string;
  rule_version: string;
  next_check: {
    status: 'RECOMMENDED' | 'PENDING' | 'CHECK_REQUIRED' | 'NOT_APPLICABLE';
    recommended_next_check_date: string | null;
    is_overdue?: boolean | null;
    reason: string;
  };
  referrals: ReferralAdvice[];
  manual_question_codes: string[];
}

export function useRecommendations(clientId: string, contactId: string | null) {
  const [revision, setRevision] = useState(0);
  const url = contactId ? routes.recommendations(clientId, contactId) : null;
  const response = useData<Recommendations>(url, revision);
  const retry = useCallback(() => setRevision(n => n + 1), []);
  return { ...response, retry };
}

const statuses = {
  RECOMMENDED: '권장일 미제공',
  PENDING: '계산 대기',
  CHECK_REQUIRED: '추가 확인 필요',
  NOT_APPLICABLE: '해당 없음'
};

export function NextCheck({ clientId, contactId }: { clientId: string; contactId: string }) {
  const { value, error, retry } = useRecommendations(clientId, contactId);
  const [retries, setRetries] = useState(0);
  const pending = value?.next_check.status === 'PENDING';

  useEffect(() => {
    if (!pending || retries >= 3) return;
    const timer = window.setTimeout(() => {
      setRetries(n => n + 1);
      retry();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [pending, retries, retry]);

  if (!value) return <Feedback error={error} retry={retry} />;
  const advice = value.next_check;
  const date = advice.status === 'RECOMMENDED' && advice.recommended_next_check_date;

  return (
    <section className="check-suggestion">
      <h3>다음 확인 일정</h3>
      <p>담당자 입력 {value.next_check_date} · 권장일 {date || statuses[advice.status]}
        {date && advice.is_overdue && <span className="badge high">기한 경과</span>}
      </p>
      <p>{advice.reason}</p>
      <details>
        <summary>추천 근거</summary>
        연락 {stamp(value.occurred_at)} · 산정 기준 {stamp(value.as_of_at)} · 규칙 {value.rule_version}
      </details>
      {value.referrals.length > 0 && <p>부서 연계 추천 {value.referrals.length}건</p>}
      {value.manual_question_codes.length > 0 && <p>직접 연계할 항목 {value.manual_question_codes.length}건</p>}
      <button className="btn text" type="button" onClick={retry}>권장일 다시 조회</button>
    </section>
  );
}

export function LatestCheck({ clientId }: { clientId: string }) {
  const [revision, setRevision] = useState(0);
  const url = clientPath(clientId) + '/history?event_type=CONTACT&page=1&page_size=1';
  const { value, error } = useData<{ items: Contact[] }>(url, revision);
  if (!value) return <Feedback error={error} retry={() => setRevision(n => n + 1)} />;
  const last = value.items[0];
  return last ? <NextCheck key={last.event_id} clientId={clientId} contactId={last.event_id} /> : null;
}
