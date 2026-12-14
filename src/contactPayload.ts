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

function contactAnswers(form: FormData, questions: ContactSheet['questions'], successful: boolean) {
  return questions.flatMap(({ question_id, label, allowed_answers, is_required }) => {
    // 실패·거부는 별도로 입력한 문항만 보내 이전 성공 답변이 섞이지 않게 한다.
    const key = successful ? question_id : 'unreached-' + question_id;
    let answer_code = form.get(key);
    if (!successful && !answer_code && is_required) {
      if (!allowed_answers.includes('UNCONFIRMED')) {
        throw new Error(label + ' 문항에 유효한 미확인 응답이 필요합니다.');
      }
      answer_code = 'UNCONFIRMED';
    }
    if (!answer_code) return [];
    if (typeof answer_code !== 'string' || (!successful && answer_code === 'NO_RISK')
      || (allowed_answers && !allowed_answers.includes(answer_code))) {
      throw new Error(label + ' 문항의 선택지를 확인해 주세요.');
    }
    return [{ question_id, answer_code }];
  });
}

export function contactBody(form: FormData, sheet: ContactSheet, result: string, linkedPlan?: Plan) {
  const successful = result === 'SUCCESS';
  const answers = contactAnswers(form, sheet.questions, successful);
  const reason = form.get(successful ? 'success_reason' : 'reason');

  return {
    expected_version: sheet.client_version,
    checklist_version_id: sheet.checklist_version_id,
    channel: form.get('channel'),
    occurred_at: new Date(form.get('at') + '+09:00').toISOString(),
    result,
    next_check_date: form.get('next'),
    memo: form.get('memo'),
    no_action_reason: typeof reason === 'string' ? reason.trim() || null : null,
    crisis_detected: successful ? form.has('crisis') : null,
    answers,
    ...(linkedPlan && { plan_id: linkedPlan.plan_id, plan_version: linkedPlan.version })
  };
}
