import type { Plan } from './model.ts';

export interface ContactSheet {
  client_version: number;
  checklist_version_id: string;
  name: string;
  version_code: string;
  questions: {
    question_id: string;
    question_code?: string;
    label: string;
    allowed_answers: string[];
    is_required: boolean;
  }[];
}

type Question = ContactSheet['questions'][number];

function unansweredQuestion(question: Question, form: FormData) {
  const { question_id, allowed_answers, label } = question;
  const code = allowed_answers.includes('UNCONFIRMED')
    ? 'UNCONFIRMED'
    : String(form.get('unreached-' + question_id) ?? '');

  if (!allowed_answers.includes(code) || code === 'NO_RISK') {
    throw new Error(label + ' 문항에 유효한 미확인 응답이 필요합니다.');
  }
  return { question_id, answer_code: code };
}

function contactAnswers(form: FormData, questions: Question[], successful: boolean) {
  // 연락이 닿지 않은 경우 성공 탭에서 입력했던 답변을 제출하지 않는다.
  if (!successful) return questions.filter(q => q.is_required).map(q => unansweredQuestion(q, form));

  return questions.flatMap(({ question_id }) => {
    const answer_code = form.get(question_id);
    return answer_code ? [{ question_id, answer_code }] : [];
  });
}

export function contactBody(form: FormData, sheet: ContactSheet, result: string, linkedPlan?: Plan) {
  const successful = result === 'SUCCESS';
  const answers = contactAnswers(form, sheet.questions, successful);

  return {
    expected_version: sheet.client_version,
    checklist_version_id: sheet.checklist_version_id,
    channel: form.get('channel'),
    occurred_at: new Date(form.get('at') + '+09:00').toISOString(),
    result,
    next_check_date: form.get('next'),
    memo: form.get('memo'),
    no_action_reason: successful ? form.get('success_reason') || null : form.get('reason'),
    crisis_detected: successful ? form.has('crisis') : null,
    answers,
    ...(linkedPlan && { plan_id: linkedPlan.plan_id, plan_version: linkedPlan.version })
  };
}
