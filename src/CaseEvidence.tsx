import { useState, type ReactNode } from 'react';
import {
  channelLabels, householdLabel, stamp, type BenefitState, type ClientDetail,
  type HistoryEvent
} from './model';

export const answers: Record<string, string> = {
  UNCONFIRMED: '미확인',
  RISK_FOUND: '위험 발견',
  NO_RISK: '위험 없음',
  NOT_APPLICABLE: '해당 없음'
};

const terms: Record<string, string> = {
  LIVING_ALONE: '독거',
  LIMITED_SUPPORT: '지원망 부족',
  HOUSING_ISSUE: '주거 불편',
  INDEPENDENT: '독립 보행',
  WALKING_AID: '보행기구 사용',
  NEEDS_ASSISTANCE: '이동 도움 필요',
  HYPERTENSION: '고혈압',
  DIABETES: '당뇨',
  ARTHRITIS: '관절염',
  HEART_DISEASE: '심장질환',
  OPEN: '신청 기간 도래',
  ON_HOLD: '판정 보류',
  CHECK_REQUIRED: '확인 필요',
  MET: '기준 충족',
  NOT_MET: '기준 미충족',
  NEEDS_CONFIRMATION: '추가 확인 필요',
  STANDARD_UNAVAILABLE: '소득 기준 미제공',
  RECEIPT_CORRECTED: '수급 정정',
  CANDIDATE: '후보',
  NOT_CANDIDATE: '조건 미충족',
  INCOMPLETE: '판정 보류',
  PENDING: '판정 보류',
  UPCOMING: '신청 예정',
  RECEIVING: '수급 중',
  DISCOVERED: '혜택 발굴',
  GUIDED: '안내 완료',
  DOCUMENTS_PREPARED: '서류 준비',
  DOCUMENTS_PREPARING: '서류 준비 중',
  APPLICATION_ASSISTED: '신청 지원',
  APPLIED: '신청 완료',
  RECEIPT_VERIFIED: '수급 확인',
  DEFERRED: '보류',
  RESUMED: '재개',
  NEEDS_REVIEW: '확인 필요',
  UNKNOWN: '미확인',
  CONFIRMED: '수급 확인',
  NOT_RECEIVING: '미수급',
  REQUESTED: '요청',
  IN_PROGRESS: '진행',
  COMPLETED: '완료',
  REJECTED: '반려',
  LOW_INCOME: '저소득',
  GENERAL: '일반',
  MISSING: '자료 누락',
  UNCONFIRMED: '미확인',
  UNAVAILABLE: '이용 불가',
  RESTRICTED: '권한 제한',
  NOT_APPLICABLE: '해당 없음',
  VERIFIED: '검증 완료',
  UNVERIFIED: '검증 전',
  AVAILABLE: '확인 가능'
};

export function label(code?: string | null) {
  return code ? terms[code] ?? code : '미확인';
}

function display(value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.map(display).join(', ') : '해당 항목 없음';
  if (typeof value === 'boolean') return value ? '예' : '아니요';
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' && value ? label(value) : '미확인';
}

const riskLabels: Record<string, string> = { HIGH: '높음', MEDIUM: '보통', LOW: '낮음' };

export function CaseFacts({ d: client }: { d: ClientDetail }) {
  const { profile, field_info: fields } = client;
  const risk = client.risk.stale ? null : client.risk;

  function fact(key: string, title: string, value: unknown) {
    const path = key.split('.');
    const parent = fields?.[path[0]];
    // 상위 항목의 열람 제한은 개별 필드에도 적용한다.
    const info = parent && parent.status !== 'AVAILABLE'
      ? parent
      : fields?.[key] ?? fields?.[path[path.length - 1]] ?? parent;
    const visible = !info || info.status === 'AVAILABLE';

    return (
      <div>
        <dt>{title}</dt>
        <dd>
          {visible ? display(value) : label(info.status)}
          {info && (
            <small>
              {info.reason} {info.source_url && /^https?:\/\//i.test(info.source_url)
                ? (
                  <a href={info.source_url} target="_blank" rel="noreferrer">{info.source_label || '출처'}</a>
                )
                : info.source_label}
              {info.checked_at && ' · ' + stamp(info.checked_at) + ' 확인'}
            </small>
          )}
        </dd>
      </div>
    );
  }

  return (
    <section className="profile-card">
      <h2>생활 여건과 자료 상태</h2>
      <dl className="case-facts">
        {fact('age', '연령', client.age == null ? null : client.age + '세')}
        {fact('household_type', '가구', householdLabel(client.household_type))}
        {fact('address', '주소', client.address)}
        {fact('phone_masked', '연락처', client.phone_masked)}
        {fact('location', '위치', client.location && client.location.latitude + ', ' + client.location.longitude)}
        {fact('profile.income_band', '소득 구간', profile?.income_band)}
        {fact('profile.vulnerability_flags', '취약 요인', profile?.vulnerability_flags)}
        {fact('profile.health_flags', '건강 정보', profile?.health_flags)}
        {fact('profile.fall_history', '낙상 이력', profile?.fall_history)}
        {fact('profile.mobility', '이동 상태', profile?.mobility)}
        {fact('profile.cooling_vulnerable', '냉방 취약', profile?.cooling_vulnerable)}
        {fact('profile.heating_vulnerable', '난방 취약', profile?.heating_vulnerable)}
        {fact('risk.score', '점수 자료', risk?.score)}
        {fact('risk.grade', '등급 자료', risk?.grade && riskLabels[risk.grade])}
        {fact('benefits', '혜택 현황', client.benefits?.map(b => [
          b.benefit_name,
          b.support_status && '지원 ' + label(b.support_status),
          '수급 ' + label(b.receipt_status),
          b.receipt_evidence,
          b.receipt_verified_at && stamp(b.receipt_verified_at),
          b.receipt_verified_by?.name
        ].filter(Boolean).join(' · ')))}
      </dl>
      <p className="tiny">담당자 {client.workers.map(w => w.name).join(', ') || '미확인'} · {client.organization.name}</p>
    </section>
  );
}

function benefitStateLabel(state?: BenefitState | null) {
  if (!state) return '미기록';
  return [
    state.support_status && label(state.support_status),
    state.receipt_status && label(state.receipt_status),
    state.receipt_evidence,
    state.receipt_verified_at && stamp(state.receipt_verified_at)
  ].filter(Boolean).join(' · ') || '미기록';
}

export function linkLabel(id?: string | null, status?: string) {
  if (status === 'STANDALONE') return '별도 상담';
  if (status === 'UNKNOWN') return '연결 미확인';
  return status === 'LINKED' || id ? '현장 기록 연결' : '연결 미확인';
}

interface EventDetailProps {
  event: HistoryEvent;
  open: (tab: 'benefits' | 'referral', id: string) => void;
  children?: ReactNode;
}

export function EventDetail({ event, open, children }: EventDetailProps) {
  const [expanded, setExpanded] = useState(false);

  function detail() {
    if (event.event_type === 'CONTACT') {
      const record = event.detail;

      return (
        <>
          <p>
            {channelLabels[record.channel]} · {record.result === 'SUCCESS' ? '확인 완료' : record.result === 'REFUSED' ? '거부' : '연락 실패'} {record.crisis_detected && '· 위기 발견'}
          </p>
          {record.version_code && <p className="tiny">확인 양식 · {record.version_code}</p>}
          {record.answers?.length === 0 && <p>입력한 답변이 없습니다.</p>}
          {record.answers?.map(answer => (
            <p key={answer.question_id}>
              {answer.question_code && <small>{answer.question_code} </small>}{answer.question_text} · <b>{answers[answer.answer_code] ?? answer.answer_code ?? '응답 없음'}</b> {answer.note}
            </p>
          ))}
          {record.memo && <p>메모 · {record.memo}</p>}
          <p>다음 확인 {record.next_check_date || '미정'}</p>
          {record.no_action_reason && <p>미조치 사유 · {record.no_action_reason}</p>}
          {expanded && children}
        </>
      );
    }
    if (event.event_type === 'BENEFIT') {
      const record = event.detail;

      return (
        <>
          <p>{record.benefit_name} · {label(record.action)} · {linkLabel(record.contact_id, record.contact_link_status)}</p>
          <p>변경 전 {benefitStateLabel(record.before_state)} → 변경 후 {benefitStateLabel(record.after_state)}</p>
          {record.reason && <p>사유 · {record.reason}</p>}
          <button className="btn" onClick={() => open('benefits', record.benefit_id)}>혜택 상세 보기</button>
        </>
      );
    }
    const record = event.detail;

    return (
      <>
        <p>
          {record.target_organization?.name} · {record.from_status && label(record.from_status) + ' → '}{label(record.to_status ?? record.current_status)}
        </p>
        <p>요청 사유 · {record.request_reason || '미기록'}</p>
        <p>요청 조치 · {record.requested_action || '미기록'} · 희망일 {record.due_date || '미정'}</p>
        {record.change_reason && <p>변경 사유 · {record.change_reason}</p>}
        <p>처리 결과 · {record.change_result || record.current_result || '미기록'}</p>
        <p>
          접수 {stamp(record.accepted_at)} · {record.rejected_at ? '반려 ' + stamp(record.rejected_at) : '완료 ' + stamp(record.completed_at)}
        </p>
        <button className="btn" onClick={() => open('referral', record.referral_id)}>연계 상세 보기</button>
      </>
    );
  }

  return (
    <details className="timeline-item" onToggle={e => setExpanded(e.currentTarget.open)}>
      <summary>
        <small>{stamp(event.occurred_at)} · {event.worker?.name || '담당자 미확인'}</small> {event.summary}
      </summary>
      {detail()}
    </details>
  );
}
