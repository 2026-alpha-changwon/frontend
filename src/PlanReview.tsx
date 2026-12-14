import { useRef, useState } from 'react';
import { reviewFields } from './integration';
import { channelLabels, localTime, monday, recommendationReason, stamp, type Plan, type Worker } from './model';
import { SaveForm } from './serverShared';
import { useAction } from './useAction';
import { request } from './workspace';

interface GenerationResult {
  created_count: number;
  refreshed_count: number;
  preserved_count: number;
  skipped_ambiguous_count: number;
}

function generationSummary(week: string, result: GenerationResult) {
  return [
    week + ' 주간 추천',
    '신규 ' + result.created_count + '건',
    '갱신 ' + result.refreshed_count + '건',
    '유지 ' + result.preserved_count + '건',
    '배정 불명확으로 제외 ' + result.skipped_ambiguous_count + '건'
  ].join(' · ');
}

interface GenerationProps {
  week: string;
  onGenerated: (message: string) => void;
}

export function GeneratePlans({ week, onGenerated }: GenerationProps) {
  const requestKey = useRef('');
  const valid = week >= monday() && new Date(week + 'T00:00:00Z').getUTCDay() === 1;
  const { busy, error, run: generate } = useAction(async () => {
    requestKey.current ||= crypto.randomUUID();
    const result = await request<GenerationResult>('/plans/generate', {
      week_start: week,
      request_key: requestKey.current
    });
    requestKey.current = '';
    onGenerated(generationSummary(week, result));
  }, '추천 생성 실패');

  return (
    <div>
      <button
        className="btn primary"
        disabled={!valid || busy}
        onClick={() => {
          if (valid) return generate();
        }}
      >
        {busy ? '생성 중…' : '주간 추천 생성'}
      </button>
      {!valid && <p className="tiny">이번 주 또는 이후 주의 월요일을 선택하세요.</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function PlanScore({ plan }: { plan: Plan }) {
  if (!Number.isFinite(plan.score)) return null;
  const at = stamp(plan.batch_as_of_at, '');
  return (
    <small className="score">
      추천 당시 점수 {plan.score}점{at && <span> ({at} 기준)</span>}
    </small>
  );
}

export function ReviewEvidence({ plan, workers }: { plan: Plan; workers?: Worker[] }) {
  const review = plan.evidence_review;
  if (!review) {
    return plan.review_status === 'CONFIRMED' ? <small className="score">근거 검토 기록 없음</small> : null;
  }
  const reviewer = workers?.find(worker => worker.id === review.reviewer_id);
  const details = [
    review.reviewed ? '근거 검토 완료' : '근거 확인 안 함',
    reviewer?.name,
    stamp(review.reviewed_at, ''),
    '추천 버전 ' + review.recommendation_version
  ];
  return <small className="score">{details.filter(Boolean).join(' · ')}</small>;
}

interface ReviewProps {
  p: Plan;
  done: () => void;
  retry: () => void;
}

export function Review({ p: plan, done, retry }: ReviewProps) {
  const confirmed = plan.review_status === 'CONFIRMED';
  const scheduleAction = confirmed ? 'RESCHEDULE' : 'CONFIRM';
  const [action, setAction] = useState<string>(scheduleAction);
  const [channel, setChannel] = useState(plan.channel === 'PHONE' ? 'PHONE' : 'VISIT');
  const scheduledAt = plan.scheduled_at ? localTime(new Date(plan.scheduled_at)) : '';
  const deferred = action === 'DEFER';
  const reasonRequired = deferred || channel !== plan.recommended_channel;

  function buildReview(values: FormData) {
    const reason = String(values.get('reason') ?? '').trim();
    if (reasonRequired && !reason) throw new Error('보류 또는 방식 변경 사유를 입력해 주세요.');
    return {
      expected_version: plan.version,
      action,
      reason: reason || null,
      ...reviewFields(values, action),
      ...(!deferred && { channel, scheduled_at: new Date(values.get('at') + '+09:00').toISOString() })
    };
  }

  return (
    <SaveForm
      label="계획 검토 결과 저장"
      path={'/plans/' + encodeURIComponent(plan.plan_id) + '/review'}
      done={done}
      build={buildReview}
      conflict={() => (
        <div className="notice">
          <p>최신 계획을 다시 불러오면 작성 중인 내용이 초기화됩니다.</p>
          <button type="button" className="btn" onClick={retry}>주간 계획 다시 불러오기</button>
        </div>
      )}
    >
      <h3>{plan.client_name} 계획 검토</h3>
      <div className="notice">
        {plan.recommended_channel && <b>추천 방식 · {channelLabels[plan.recommended_channel]}</b>}
        <p>{recommendationReason(plan)}</p>
        <PlanScore plan={plan} />
        {plan.needs_benefit_review && <span className="badge medium">혜택 확인 필요</span>}
        <ReviewEvidence plan={plan} />
      </div>
      {action === 'CONFIRM' && (
        <label className="crisis-check">
          <input name="evidence_reviewed" type="checkbox" />
          추천 근거를 직접 확인했습니다
        </label>
      )}
      <label className="field">
        조치
        <select value={action} onChange={e => setAction(e.target.value)}>
          <option value={scheduleAction}>{confirmed ? '일정 변경' : '확정'}</option>
          <option value="DEFER">보류</option>
        </select>
      </label>
      {!deferred && (
        <div className="form-grid">
          <label className="field">
            방식
            <select value={channel} onChange={e => setChannel(e.target.value)}>
              <option value="VISIT">방문</option>
              <option value="PHONE">전화</option>
            </select>
          </label>
          <label className="field">
            예정 일시 (한국 시간)
            <input name="at" type="datetime-local" defaultValue={scheduledAt} required />
          </label>
        </div>
      )}
      <label className="field">
        검토 사유
        <textarea name="reason" required={reasonRequired} />
      </label>
    </SaveForm>
  );
}
