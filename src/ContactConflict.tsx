import { useState } from 'react';
import { answers } from './CaseEvidence';
import { channelLabels, clientPath, stamp, type Client, type ClientDetail, type Plan } from './model';
import { Feedback, useResource } from './serverShared';
import { readPages, request, type ContactSheet } from './workspace';

export interface ContactDraft {
  client: Client;
  sheet: ContactSheet;
  plan?: Plan;
}

export type Choices = Record<string, string>;

export function canLinkPlan(plan?: Plan) {
  return plan?.review_status === 'CONFIRMED' && plan.execution_status !== 'CONFIRMED';
}

export function retainAnswers(previous: ContactSheet, next: ContactSheet, choices: Choices) {
  const kept: Choices = {};
  for (const question of next.questions) {
    const old = previous.questions.find(item => item.question_id === question.question_id);

    if (!old || old.label !== question.label || old.question_code !== question.question_code) continue;
    const choice = choices[question.question_id];
    if (question.allowed_answers.includes(choice)) kept[question.question_id] = choice;
  }
  return kept;
}

async function readLatestDraft({
  client,
  plan
}: ContactDraft, week: string, signal: AbortSignal): Promise<ContactDraft> {
  const path = clientPath(client.id);
  const [current, sheet, plans] = await Promise.all([
    request<ClientDetail>(path, undefined, signal),
    request<ContactSheet>(path + '/contact-form', undefined, signal),
    plan ? readPages<Plan>('/plans?week_start=' + week, signal) : []
  ]);
  const linkedPlan = plans.find(item => item.plan_id === plan?.plan_id && item.client_id === client.id);
  return { client: current, sheet, plan: linkedPlan };
}

function describePlan(plan?: Plan) {
  if (!plan) return '연결 불가';

  return channelLabels[plan.channel] + ' · ' + stamp(plan.scheduled_at) + ' (v' + plan.version + ')';
}

function compareDrafts(start: ContactDraft, latest: ContactDraft) {
  const checklist = ({ sheet }: ContactDraft) => sheet.version_code + ' · ' + sheet.questions.length + '개';
  const rows = [
    ['대상자 버전', start.sheet.client_version, latest.sheet.client_version],
    ['최근 시도', stamp(start.client.last_attempt_at), stamp(latest.client.last_attempt_at)],
    ['성공 확인', stamp(start.client.last_success_at), stamp(latest.client.last_success_at)],
    ['다음 확인일', start.client.next_check_date || '미정', latest.client.next_check_date || '미정'],
    ['체크리스트', checklist(start), checklist(latest)]
  ];
  if (start.plan) rows.push(['연결 계획', describePlan(start.plan), describePlan(latest.plan)]);
  return rows;
}

interface ConflictProps {
  draft: ContactDraft;
  choices: Choices;
  week: string;
  accept: (next: ContactDraft, kept: Choices) => void;
}

export function ContactConflict({ draft, choices, week, accept }: ConflictProps) {
  const [revision, retry] = useState(0);
  const { value: latest, error } = useResource('compare-' + revision, signal => readLatestDraft(draft, week, signal));
  if (!latest) return <Feedback error={error} retry={() => retry(n => n + 1)} />;
  const kept = retainAnswers(draft.sheet, latest.sheet, choices);
  const recheck = draft.sheet.questions.filter(({ question_id }) => choices[question_id] && !kept[question_id]);
  const unlinkPlan = draft.plan && !canLinkPlan(latest.plan);
  const next = { ...latest, plan: unlinkPlan ? undefined : latest.plan };

  return (
    <section className="notice" role="alert">
      <h3>다른 변경 사항이 있습니다</h3>
      <p>현재 입력은 유지됩니다. 최신 정보와 비교한 뒤 저장해 주세요.</p>
      <div className="table-wrap responsive-records">
        <table>
          <thead><tr><th>항목</th><th>작성 시작</th><th>최신 정보</th></tr></thead>
          <tbody>
            {compareDrafts(draft, latest).map(([label, initial, current]) => (
              <tr key={label}>
                <td data-label="항목">{label}</td>
                <td data-label="작성 시작">{initial}</td>
                <td data-label="최신 정보">{current}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {recheck.map(({ question_id, label }) => {
        const answer = choices[question_id];
        return <p key={question_id}>재확인 필요 · {label} (기존 입력 {answers[answer] ?? answer})</p>;
      })}
      {unlinkPlan && <p>이미 처리됐거나 사용할 수 없는 계획입니다. 중복 기록 여부를 확인하세요.</p>}
      <p>입력한 다음 확인일을 유지합니다. 문항과 선택지가 일치하는 답변만 옮깁니다.</p>
      <button type="button" className="btn" onClick={() => accept(next, kept)}>
        {unlinkPlan ? '계획 연결을 해제하고 최신 양식 검토' : '최신 버전으로 입력 계속'}
      </button>
    </section>
  );
}
