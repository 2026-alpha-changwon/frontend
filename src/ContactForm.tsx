import { useState } from 'react';
import { answers } from './CaseEvidence';
import { ContactConflict, type Choices, type ContactDraft } from './ContactConflict';
import { features, routes } from './integration';
import { channelLabels, clientPath, localTime, stamp, type Client } from './model';
import { Feedback, SaveForm, useData } from './serverShared';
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
            <label htmlFor={inputId}>{question.label} {question.is_required && <small>필수</small>}</label>
            <select
              id={inputId}
              required={question.is_required}
              name={id}
              value={choices[id] || ''}
              onChange={e => onAnswer(id, e.target.value)}
            >
              <option value="">확인 결과 선택</option>
              {question.allowed_answers.map(code => <option key={code} value={code}>{answers[code] ?? code}</option>)}
            </select>
          </div>
        );
      })}
    </section>
  );
}

function UnreachedChecklist({ sheet }: { sheet: ContactSheet }) {
  const required = sheet.questions.filter(question => question.is_required);
  if (!required.length) return null;
  const needsChoice = required.filter(question => !question.allowed_answers.includes('UNCONFIRMED'));

  return (
    <div className="notice">
      <p>연락이 닿지 않아 확인할 수 없는 필수 항목은 ‘미확인’으로 기록합니다. 성공 시 선택한 답변은 전송하지 않습니다.</p>
      {needsChoice.map(question => (
        <label className="field" key={question.question_id}>
          {question.label}
          <select required name={'unreached-' + question.question_id} defaultValue="">
            <option value="">서버가 허용한 응답 선택</option>
            {question.allowed_answers.filter(code => code !== 'NO_RISK').map(code => <option key={code} value={code}>{answers[code] ?? code}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
}

interface ContactFormProps extends ContactDraft {
  week: string;
  done: (saved: SavedContact, openBenefits: boolean) => void;
}

export function ContactForm({ client, sheet, plan, week, done }: ContactFormProps) {
  const [draft, setDraft] = useState<ContactDraft>({ client, sheet, plan });
  const [choices, setChoices] = useState<Choices>({});
  const [result, setResult] = useState('SUCCESS');
  const [startedAt] = useState(() => localTime(new Date()));
  const [openBenefits, setOpenBenefits] = useState(false);
  const [occurredAt, setOccurredAt] = useState(startedAt);
  const success = result === 'SUCCESS';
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
      {success
        ? (
          <Checklist
            sheet={draft.sheet}
            choices={choices}
            onAnswer={(id, code) => setChoices(previous => ({ ...previous, [id]: code }))}
          />
        )
        : <UnreachedChecklist sheet={draft.sheet} />}
      <label hidden={!success} className={success ? 'crisis-check' : ''}>
        <input type="checkbox" name="crisis" disabled={!success} /> 위기 발견으로 기록
      </label>
      <label className="field" style={success ? { display: 'none' } : {}}>
        미조치 사유
        <input list="no-action-reasons" name="reason" required={!success} disabled={success} />
        <datalist id="no-action-reasons">
          {['연락 불가', '대상자 거부', '자원 부족', '기타'].map(s => <option key={s}>{s}</option>)}
        </datalist>
      </label>
      {features.successReason && (
        <label className="field" style={!success ? { display: 'none' } : {}}>
          후속 조치가 없는 경우 사유 (선택)
          <input name="success_reason" disabled={!success} />
        </label>
      )}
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

interface Check {
  status: 'PENDING' | 'RUNNING' | 'COMPLETE' | 'INCOMPLETE' | 'FAILED';
  client_version: number;
  contact_id: string;
  recommended_check_date: string | null;
  reason: string;
  basis: string[];
  as_of_at: string;
  rule_version: string;
}

const calculations: Record<string, string> = {
  PENDING: '계산 대기',
  RUNNING: '계산 중',
  COMPLETE: '계산 완료',
  INCOMPLETE: '추가 확인 필요',
  FAILED: '계산 실패'
};

interface NextCheckProps {
  client: Client;
  done: () => void;
  contactId?: string;
}

export function NextCheck({ client, done, contactId }: NextCheckProps) {
  const [revision, setRevision] = useState(0);
  const path = routes.nextCheck(client.id);
  const { value: check, error } = useData<Check>(path, revision);
  const refresh = () => setRevision(n => n + 1);
  if (!check) return <Feedback error={error} retry={refresh} />;
  const date = check.status === 'COMPLETE' && check.recommended_check_date;
  const outdated = contactId && contactId !== check.contact_id;
  const overdue = date && date < localTime(new Date()).slice(0, 10);
  const pending = check.status === 'PENDING' || check.status === 'RUNNING';
  const recommendation = outdated ? '최신 기록 반영 대기' : date || (pending ? '계산 대기' : '추가 확인 필요');
  const canApply = !outdated && date && !overdue && date !== client.next_check_date;

  return (
    <div className="check-suggestion">
      <h3>다음 확인 일정</h3>
      <p>
        담당자 입력 {client.next_check_date || '미정'} · 권장일 {recommendation}
        {!outdated && overdue && <span className="badge high">기한 경과</span>}
      </p>
      {!outdated && (
        <>
          <p>{check.reason}</p>
          <details>
            <summary>추천 근거</summary>
            {check.basis?.join(' · ')} · {stamp(check.as_of_at)} · 규칙 {check.rule_version}
          </details>
        </>
      )}
      <button className="btn text" type="button" onClick={refresh}>권장일 다시 조회</button>
      {canApply && (
        <SaveForm
          path={path}
          label="권장일로 일정 변경"
          build={() => ({
            expected_version: check.client_version,
            contact_id: check.contact_id,
            next_check_date: date,
            rule_version: check.rule_version
          })}
          done={done}
        >
          <span className="tiny">적용하면 기존 확인일이 변경됩니다.</span>
        </SaveForm>
      )}
    </div>
  );
}

interface ReceiptProps {
  saved: SavedContact;
  clientId: string;
  open: (tab: 'benefits' | 'referral') => void;
}

export function ContactReceipt({ saved, open, clientId }: ReceiptProps) {
  const [revision, refresh] = useState(0);
  const live = useData<{ calculation_status: string }>(revision ? clientPath(clientId) + '/risk' : null, revision);
  const success = saved.result === 'SUCCESS';
  const resultLabel = success ? '확인 완료' : saved.result === 'FAILED' ? '연락 실패' : '거부';
  const pending = ['PENDING', 'RUNNING'].includes(saved.calculation_status);
  const refreshing = !!revision && !live.value && !live.error;

  return (
    <section className="notice receipt" role="status">
      <b>현장 기록 저장 완료 · {saved.contact_id}</b>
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
      {success && (
        <div className="actions">
          <button className="btn" onClick={() => open('benefits')}>혜택 기록 이어가기</button>
          <button className="btn" onClick={() => open('referral')}>부서 연계하기</button>
        </div>
      )}
    </section>
  );
}
