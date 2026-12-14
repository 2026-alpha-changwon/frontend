import { useRef, useState } from 'react';
import { features, reviewFields } from './integration';
import { channelLabels, localTime, monday, recommendationReason, stamp, type Plan } from './model';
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

interface ReviewProps {
  p: Plan;
  done: () => void;
}

export function Review({ p: plan, done }: ReviewProps) {
  const confirmed = plan.review_status === 'CONFIRMED';
  const scheduleAction = confirmed ? 'RESCHEDULE' : 'CONFIRM';
  const [action, setAction] = useState<string>(scheduleAction);
  const [channel, setChannel] = useState(plan.channel === 'PHONE' ? 'PHONE' : 'VISIT');
  const scheduledAt = plan.scheduled_at ? localTime(new Date(plan.scheduled_at)) : '';
  const deferred = action === 'DEFER';
  const reasonRequired = deferred || channel !== plan.recommended_channel;

  function buildReview(values: FormData) {
    return {
      expected_version: plan.version,
      action,
      reason: values.get('reason') || null,
      ...reviewFields(values, action, plan.recommendation_version),
      ...(!deferred && { channel, scheduled_at: new Date(values.get('at') + '+09:00').toISOString() })
    };
  }

  return (
    <SaveForm
      label="계획 검토 결과 저장"
      path={'/plans/' + encodeURIComponent(plan.plan_id) + '/review'}
      done={done}
      build={buildReview}
    >
      <h3>{plan.client_name} 계획 검토</h3>
      <div className="notice">
        {plan.recommended_channel && <b>추천 방식 · {channelLabels[plan.recommended_channel]}</b>}
        <p>{recommendationReason(plan)}</p>
        <PlanScore plan={plan} />
        {plan.needs_benefit_review && <span className="badge medium">혜택 확인 필요</span>}
        {plan.basis_reviewed && (
          <p>지난 검토 {plan.reviewed_by?.name} · {stamp(plan.reviewed_at)} · {plan.recommendation_version}</p>
        )}
      </div>
      {!deferred && (features.basisReview
        ? (
          <label className="crisis-check">
            <input name="basis_reviewed" type="checkbox" />
            추천 근거를 직접 확인했습니다
          </label>
        )
        : <p className="tiny">현재 서버에서는 근거 검토 여부를 별도로 기록하지 않습니다.</p>)}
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
