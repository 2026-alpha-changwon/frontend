import { useState } from 'react';
import { answers } from './CaseEvidence';
import { ContactConflict, retainAnswers, type Choices, type ContactDraft } from './ContactConflict';
import { channelLabels, clientPath, localTime, stamp } from './model';
import { SaveForm, useData } from './serverShared';
import { contactBody, type ContactSheet } from './workspace';

export { retainAnswers } from './ContactConflict';

export interface Receipt {
  plan?: { execution_status: 'CONFIRMED' | 'CONTACT_FAILED' };
  contact_id: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  next_check_date: string | null;
  calculation_status: string;
}

export interface SavedContact extends Receipt {
  result: string;
  channel: 'VISIT' | 'PHONE';
  occurred_at: string;
}

interface ChecklistProps {
  sheet: ContactSheet;
  choices: Choices;
  onAnswer: (id: string, code: string) => void;
}

function Checklist({ sheet, choices, onAnswer }: ChecklistProps) {
  return (
    <section className="check-list">
      <h3 className="check-heading">{sheet.name} ({sheet.version_code}) <small>{sheet.questions.length}문항</small></h3>
      {sheet.questions.map(question => {
        const id = question.question_id;
        const inputId = 'question-' + id;

        return (
          <div className="check-row" key={id}>
            <label htmlFor={inputId}>
              {question.label} {question.is_required && <small>필수</small>}
              {question.question_code && <span className="score">{question.question_code}</span>}
            </label>
            <select
              id={inputId}
              required={question.is_required}
              name={id}
              value={choices[id] || ''}
              onChange={e => onAnswer(id, e.target.value)}
            >
              <option value="">{question.is_required ? '확인 결과 선택' : '응답 생략'}</option>
              {question.allowed_answers.map(code => <option key={code} value={code}>{answers[code] ?? code}</option>)}
            </select>
          </div>
        );
      })}
    </section>
  );
}

function UnreachedChecklist({ sheet, choices, onAnswer }: ChecklistProps) {
  if (!sheet.questions.length) return null;

  function field(question: ContactSheet['questions'][number]) {
    const allowed = question.allowed_answers.filter(code => code !== 'NO_RISK');
    const initial = question.is_required && allowed.includes('UNCONFIRMED') ? 'UNCONFIRMED' : '';
    return (
      <label className="field" key={question.question_id}>
        {question.label} {question.is_required && ' (필수)'} {question.question_code}
        <select
          required={question.is_required}
          name={'unreached-' + question.question_id}
          value={choices[question.question_id] ?? initial}
          onChange={event => onAnswer(question.question_id, event.target.value)}
        >
          <option value="">{question.is_required ? '확인 결과 선택' : '응답 생략'}</option>
          {allowed.map(code => <option key={code} value={code}>{answers[code] ?? code}</option>)}
        </select>
      </label>
    );
  }

  const optional = sheet.questions.filter(question => !question.is_required);
  return (
    <div className="notice">
      <p>확인 완료 화면에서 선택한 답변은 전송하지 않습니다. 응답을 생략하면 미확인으로 기록되지 않습니다.</p>
      {sheet.questions.filter(question => question.is_required).map(field)}
      {optional.length > 0 && (
        <details>
          <summary>선택 문항 {optional.length}개</summary>
          {optional.map(field)}
        </details>
      )}
    </div>
  );
}

interface ContactFormProps extends ContactDraft {
  week: string;
  done: (saved: SavedContact, openBenefits: boolean) => void;
}

export function ContactForm({ client, sheet, plan, week, done }: ContactFormProps) {
  const [draft, setDraft] = useState<ContactDraft>({ client, sheet, plan });
  const [complete, setComplete] = useState<Choices>({});
  const [unreached, setUnreached] = useState<Choices>({});
  const [result, setResult] = useState('SUCCESS');
  const [startedAt] = useState(() => localTime(new Date()));
  const [openBenefits, setOpenBenefits] = useState(false);
  const [occurredAt, setOccurredAt] = useState(startedAt);
  const success = result === 'SUCCESS';
  const Questions = success ? Checklist : UnreachedChecklist;
  const choices = success ? complete : unreached;
  const setChoices = success ? setComplete : setUnreached;
  const defaultDate = client.next_check_date && client.next_check_date >= startedAt.slice(0, 10)
    ? client.next_check_date
    : '';

  function afterSave(receipt: Receipt, values: FormData) {
    const saved = {
      ...receipt,
      result,
      channel: values.get('channel') as SavedContact['channel'],
      occurred_at: new Date(values.get('at') + '+09:00').toISOString()
    };
    done(saved, success && openBenefits);
  }

  function compare(resolve: () => void) {
    return (
      <ContactConflict
        draft={draft}
        choices={choices}
        week={week}
        accept={(next, kept) => {
          setDraft(next);
          setChoices(kept);
          if (success) setUnreached(retainAnswers(draft.sheet, next.sheet, unreached));
          else setComplete(retainAnswers(draft.sheet, next.sheet, complete));
          resolve();
        }}
      />
    );
  }

  return (
    <SaveForm<Receipt>
      label="현장 기록 저장"
      path={clientPath(client.id) + '/contacts'}
      done={afterSave}
      conflict={compare}
      build={form => contactBody(form, draft.sheet, result, draft.plan)}
    >
      <div className="notice">
        {client.name} (가상) · {client.region.name}{draft.plan && <> · 확정 계획 연결</>}
        <br />
        연락 실패·거부는 최근 성공 확인일을 갱신하지 않습니다.
      </div>
      <div className="form-grid">
        <label className="field">
          확인 방식
          <select name="channel" defaultValue={plan?.channel === 'PHONE' ? 'PHONE' : 'VISIT'}>
            <option value="VISIT">방문</option>
            <option value="PHONE">전화</option>
          </select>
        </label>
        <label className="field">
          확인 결과
          <select value={result} onChange={e => setResult(e.target.value)}>
            <option value="SUCCESS">확인 완료</option>
            <option value="FAILED">연락 실패</option>
            <option value="REFUSED">거부</option>
          </select>
        </label>
      </div>
      <label className="field">
        확인 일시 (한국 시간)
        <input
          required
          type="datetime-local"
          name="at"
          value={occurredAt}
          onChange={e => setOccurredAt(e.target.value)}
          max={localTime(new Date())}
        />
      </label>
      <Questions
        sheet={draft.sheet}
        choices={choices}
        onAnswer={(id, code) => setChoices(previous => ({ ...previous, [id]: code }))}
      />
      <label hidden={!success} className={success ? 'crisis-check' : ''}>
        <input type="checkbox" name="crisis" disabled={!success} /> 위기 발견으로 기록
      </label>
      <label className="field" hidden={success}>
        미조치 사유 (선택)
        <input list="no-action-reasons" name="reason" maxLength={2000} disabled={success} />
        <datalist id="no-action-reasons">
          {['연락 불가', '대상자 거부', '자원 부족', '기타'].map(s => <option key={s}>{s}</option>)}
        </datalist>
      </label>
      <label className="field" hidden={!success}>
        후속 조치가 없는 경우 사유 (선택)
        <input name="success_reason" maxLength={2000} disabled={!success} />
      </label>
      <label className="field">메모<textarea name="memo" maxLength={2000} /></label>
      <label className="field">
        다음 확인일
        <input
          name="next"
          required
          type="date"
          min={occurredAt.slice(0, 10)}
          defaultValue={defaultDate}
        />
      </label>
      {success && (
        <label className="crisis-check">
          <input
            type="checkbox"
            checked={openBenefits}
            onChange={e => setOpenBenefits(e.target.checked)}
          />
          저장 후 현장에서 안내·지원한 혜택 기록
        </label>
      )}
    </SaveForm>
  );
}

const calculations: Record<string, string> = {
  PENDING: '계산 대기',
  RUNNING: '계산 중',
  COMPLETE: '계산 완료',
  INCOMPLETE: '추가 확인 필요',
  FAILED: '계산 실패'
};

interface ReceiptProps {
  saved: SavedContact;
  clientId: string;
  open: (tab: 'benefits' | 'referral') => void;
}

export function ContactReceipt({ saved, open, clientId }: ReceiptProps) {
  const [revision, refresh] = useState(0);
  const live = useData<{ calculation_status: string }>(clientPath(clientId) + '/risk', revision);
  const success = saved.result === 'SUCCESS';
  const resultLabel = success ? '확인 완료' : saved.result === 'FAILED' ? '연락 실패' : '거부';
  const pending = ['PENDING', 'RUNNING'].includes(saved.calculation_status);
  const refreshing = !live.value && !live.error;

  return (
    <section className="notice receipt" role="status">
      <b>현장 기록 저장 완료</b>
      <p>{channelLabels[saved.channel]} {stamp(saved.occurred_at)} ({resultLabel})</p>
      <p>
        최근 시도 {stamp(saved.last_attempt_at)}<br />최근 성공 {stamp(saved.last_success_at, '이력 없음')}<br />다음 확인일 {saved.next_check_date || '미정'}
      </p>
      {saved.plan && <p>연결 계획 · {saved.plan.execution_status === 'CONFIRMED' ? '확인 완료' : '연락 실패'}</p>}
      <p>
        저장 시 위험점수 {calculations[saved.calculation_status] ?? saved.calculation_status ?? '계산 상태 미제공'}
      </p>
      {pending && (
        <div>
          {live.value && (
            <strong>
              현재 상태 · {calculations[live.value.calculation_status] ?? live.value.calculation_status}
            </strong>
          )}
          {live.error && <span role="alert">{live.error}</span>}
          <button
            type="button"
            className="btn text"
            onClick={() => refresh(n => n + 1)}
            disabled={refreshing}
          >계산 상태 확인</button>
        </div>
      )}
      <div className="actions">
        {success && <button className="btn" onClick={() => open('benefits')}>혜택 기록 이어가기</button>}
        <button className="btn" onClick={() => open('referral')}>부서 연계하기</button>
      </div>
    </section>
  );
}
