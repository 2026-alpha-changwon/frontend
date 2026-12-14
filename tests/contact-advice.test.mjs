import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { contactBody } from '../src/contactPayload.ts';

const server = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
  plugins: [{
    name: 'contact-fixtures',
    load(id) {
      if (!id.endsWith('/src/serverShared.tsx')) return;
      return `
        export * from '/src/serverShared.tsx?original';
        export const responses = new Map();
        export function useData(path) {
          if (path === null) return {};
          if (!responses.has(path)) throw new Error('Unexpected request ' + path);
          return { value: responses.get(path) };
        }
      `;
    }
  }]
});
after(() => server.close());

const load = name => server.ssrLoadModule('/src/' + name + '.tsx');
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const { responses } = await load('serverShared');
const { NextCheck, LatestCheck } = await load('ContactAdvice');
const { actionBody, contactOptions, BenefitCard } = await load('Benefits');
const { linkLabel, EventDetail } = await load('CaseEvidence');
const { ReferralForm } = await load('ReferralForm');
const { referralStatusBody } = await load('ServerServices');
const contactId = '4046e2af-a409-41db-b050-2dfbc8d4d776';
const path = '/clients/client';
const recommendations = path + '/contacts/' + contactId + '/recommendations';
const at = '2026-12-14T10:00:00+09:00';
const contact = {
  event_id: contactId, event_type: 'CONTACT', occurred_at: at,
  detail: { result: 'SUCCESS', channel: 'VISIT', version_code: 'SAFETY-CHECK-2026-02', answers: [
    { question_id: 'fall', question_code: 'FALL', question_text: '낙상 위험', answer_code: 'RISK_FOUND' },
    { question_id: 'meal', question_code: 'MEAL', question_text: '식사 지원', answer_code: 'RISK_FOUND' }
  ] }
};
const advice = {
  contact_id: contactId, occurred_at: at, as_of_at: at, next_check_date: '2026-12-23',
  rule_version: 'DEMO-FOLLOWUP-2026-01',
  next_check: { status: 'RECOMMENDED', recommended_next_check_date: '2026-12-21', reason: '일주일 뒤 확인' },
  manual_question_codes: ['MEAL'],
  referrals: [{
    target_organization_id: 'org', service_type: 'VISITING_HEALTH',
    question_codes: ['FALL'], reason: '낙상 확인', requested_action: '방문 상담'
  }]
};

test('연락별 권장일은 기록 당시 입력일과 별도로 표시하고 변경 요청을 만들지 않는다', () => {
  responses.set(path + '/history?event_type=CONTACT&page=1&page_size=1', { items: [contact] });
  responses.set(recommendations, advice);
  const html = render(LatestCheck, { clientId: 'client' });
  assert.match(html, /담당자 입력 2026-12-23 · 권장일 2026-12-21/);
  assert.match(html, /일주일 뒤 확인/);
  assert.doesNotMatch(html, /<form|일정 변경|기한 경과/);
  for (const [status, text] of [['PENDING', '계산 대기'], ['CHECK_REQUIRED', '추가 확인 필요'], ['NOT_APPLICABLE', '해당 없음']]) {
    responses.set(recommendations, { ...advice, next_check: { status, recommended_next_check_date: null } });
    const result = render(NextCheck, { clientId: 'client', contactId });
    assert.ok(result.includes(text));
    assert.doesNotMatch(result, /2026-12-21/);
  }
});

test('연락에서 추천을 불러오고 당시 지역의 기관과 확인된 위험만 연계 양식에 제안한다', () => {
  responses.set(recommendations, advice);
  responses.set(path + '/referral-organizations?contact_id=' + contactId, {
    contact_id: contactId,
    items: [{ id: 'org', name: '상담센터', services: [{ service_type: 'VISITING_HEALTH', service_description: '방문건강' }] }]
  });
  const html = render(ReferralForm, { clientId: 'client', path, contact });
  assert.match(html, /담당자가 직접 연계할 항목 · 식사 지원/);
  assert.match(html, /낙상 확인.*방문 상담.*추천 내용으로 작성/s);
  assert.doesNotMatch(html, /<textarea[^>]*>낙상 확인/);
  const timeline = render(EventDetail, { event: contact });
  assert.ok(timeline.includes(contact.detail.version_code));
  assert.ok(!timeline.includes(contactId));
});

test('연계 가능 기관이 없어도 직접 확인할 문항은 표시한다', () => {
  responses.set(recommendations, { ...advice, referrals: [] });
  responses.set(path + '/referral-organizations?contact_id=' + contactId, { contact_id: contactId, items: [] });
  const html = render(ReferralForm, { clientId: 'client', path, contact });
  assert.match(html, /식사 지원.*등록된 연계 기관이 없습니다/s);
  assert.doesNotMatch(html, /<form/);
});

test('선택 문항의 생략과 미확인을 구분하고 실패·거부의 위험 없음은 거부한다', () => {
  const sheet = { questions: [{ question_id: 'q', label: '낙상', is_required: false, allowed_answers: ['UNCONFIRMED', 'NO_RISK'] }] };
  const form = new FormData();
  form.set('at', '2026-12-14T10:00');
  form.set('success_reason', '상담만 진행');
  assert.deepEqual(contactBody(form, sheet, 'SUCCESS').answers, []);
  form.set('q', 'UNCONFIRMED');
  assert.equal(contactBody(form, sheet, 'SUCCESS').answers[0].answer_code, 'UNCONFIRMED');
  assert.equal(contactBody(form, sheet, 'SUCCESS').no_action_reason, '상담만 진행');
  assert.deepEqual(contactBody(form, sheet, 'FAILED').answers, []);
  form.set('unreached-q', 'UNCONFIRMED');
  assert.equal(contactBody(form, sheet, 'FAILED').answers[0].answer_code, 'UNCONFIRMED');
  form.set('unreached-q', 'NO_RISK');
  assert.throws(() => contactBody(form, sheet, 'REFUSED'), /선택지/);
});

test('혜택은 성공 연락만 연결하고 별도 상담 시 연락 키를 생략한다', () => {
  const failed = { ...contact, event_id: 'failed', detail: { ...contact.detail, result: 'FAILED' } };
  const contacts = contactOptions([contact, failed], { result: 'SUCCESS', contact_id: contactId });
  assert.deepEqual(contacts.map(c => c.id), [contactId]);
  const entry = { benefit_id: 'benefit', name: '상담', guidance: { benefit_version_id: 'current' } };
  const form = new FormData();
  assert.deepEqual(actionBody(entry, 'GUIDED', form), { action: 'GUIDED', expected_version: null, benefit_version_id: 'current' });
  form.set('contact_id', contactId);
  assert.equal(actionBody(entry, 'GUIDED', form).contact_id, contactId);
  const html = render(BenefitCard, { path: '/benefits', contacts, entry, initial: contactId });
  assert.match(html, /별도 상담.*방문 확인 완료/s);
  assert.ok(!html.replace(/<[^>]+>/g, '').includes(contactId));
  assert.equal(linkLabel(contactId, 'LINKED'), '현장 기록 연결');
  assert.equal(linkLabel(null, 'STANDALONE'), '별도 상담');
  assert.equal(linkLabel(null, 'UNKNOWN'), '연결 미확인');
});

test('수급 정정은 현재 버전, 정정 사유, 기관 확인 근거와 확인 일시를 전송한다', () => {
  const form = new FormData();
  form.set('reason', '기존 확인 오류');
  form.set('evidence', '기관 재회신');
  form.set('at', '2026-12-14T10:00');
  const payload = actionBody({ version: 3 }, 'RECEIPT_CORRECTED', form);
  assert.deepEqual(payload, {
    action: 'RECEIPT_CORRECTED', expected_version: 3, benefit_version_id: null,
    reason: '기존 확인 오류', receipt_status: 'NOT_RECEIVING',
    receipt_evidence: '기관 재회신', receipt_verified_at: '2026-12-14T01:00:00.000Z'
  });
});

test('수신 처리의 진행 사유는 선택이며 완료 결과와 반려 사유는 result로 전송한다', () => {
  assert.deepEqual(referralStatusBody(1, 'IN_PROGRESS', ''), { expected_version: 1, status: 'IN_PROGRESS' });
  for (const status of ['REJECTED', 'COMPLETED']) {
    assert.deepEqual(referralStatusBody(2, status, '처리 내용'), { expected_version: 2, status, result: '처리 내용' });
    assert.throws(() => referralStatusBody(2, status, '   '), /처리 결과/);
  }
});
