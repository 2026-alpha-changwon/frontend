import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockGateway, weeklyContacts } from '../src/workspace.ts';
import { NOW, WEEK, score } from '../src/model.ts';

function setup() {
  let saved = null;
  return createMockGateway({ getItem: () => saved, setItem: (_, value) => { saved = value; } }, 0);
}
const clientId = 'CW-004';
const id = 'CT-TEST-001';
const contact = { kind: 'contact', clientId, id, values: {
  channel: '전화', at: NOW, result: '연락 실패', answers: { '낙상 위험': '위험 발견' },
  crisis: true, notes: '연락이 닿지 않아 재시도 예정', nextCheck: '2026-10-28', noAction: '연락 불가',
}};
const report = state => weeklyContacts(state.contacts, new Set([clientId]), WEEK);

test('failed write persists nothing; retry retains payload; same submission is idempotent', async () => {
  const gateway = setup();
  const before = await gateway.read();
  gateway.failNextRecord();
  await assert.rejects(gateway.execute(contact), /가상 저장 실패/);
  assert.deepEqual(await gateway.read(), before);
  const after = await gateway.execute(contact);
  assert.equal(after.contacts[0].notes, contact.values.notes);
  assert.equal(after.contacts[0].nextCheck, contact.values.nextCheck);
  await gateway.execute(contact);
  assert.equal((await gateway.read()).contacts.filter(c => c.id === id).length, 1);
});

test('no contact or refusal never becomes a successful contact or changes the success date', async () => {
  const gateway = setup();
  const initial = (await gateway.read()).clients.find(c => c.id === clientId);
  await gateway.execute(contact);
  await gateway.execute({ ...contact, id: 'CT-REFUSED', values: { ...contact.values, result: '거부' } });
  const state = await gateway.read();
  const updated = state.clients.find(c => c.id === clientId);
  assert.equal(updated.lastConfirmed, initial.lastConfirmed);
  assert.equal(updated.nextCheck, initial.nextCheck);
  assert.deepEqual(updated.factors, initial.factors);
  assert.equal(report(state).confirmed.size, 0);
  assert.equal(report(state).calls, 0);
  assert.equal(report(state).crises, 0);
  assert.equal(report(state).failures, 2);
});

test('repeated successful contact counts once for confirmation rate and later failure does not undo completion', async () => {
  const gateway = setup();
  const initial = (await gateway.read()).clients.find(c => c.id === clientId);
  const success = { ...contact, values: { ...contact.values, result: '확인 완료', channel: '방문' } };
  await gateway.execute(success);
  await gateway.execute({ ...success, id: 'CT-TEST-002' });
  const state = await gateway.execute({ ...contact, id: 'CT-TEST-003' });
  const updated = state.clients.find(c => c.id === clientId);
  assert.equal(updated.lastConfirmed, NOW);
  assert.notEqual(score(updated), score(initial));
  assert.equal(state.queue.find(q => q.clientId === clientId).execution, '확인 완료');
  assert.equal(report(state).confirmed.size, 1);
  assert.equal(report(state).visits, 2);
  assert.equal(report(state).failures, 1);
});

test('plan, benefit and referral commands persist and use assigned role', async () => {
  const gateway = setup();
  await gateway.execute({kind:'plan',clientId,values:{channel:'전화',review:'확정',schedule:NOW,reason:'가상 일정'}});
  await gateway.execute({kind:'benefit',clientId,benefitId:'care',status:'신청 지원'});
  await gateway.execute(contact);
  const state = await gateway.execute({kind:'referral',clientId,values:{contactId:id,department:'가상 보건소',reason:'상담',action:'전화',due:'2026-10-27'}});
  assert.equal(state.queue.find(q=>q.clientId===clientId).review,'확정');
  assert.equal(state.clients.find(c=>c.id===clientId).benefits.find(b=>b.id==='care').status,'신청 지원');
  const ref = state.referrals[0];
  await assert.rejects(gateway.execute({kind:'process',id:ref.id,status:'진행',note:'접수'}),/변경할 수 없습니다/);
  await gateway.execute({kind:'account',id:'m1'});
  assert.equal((await gateway.execute({kind:'process',id:ref.id,status:'진행',note:'접수'})).referrals[0].status,'진행');
});
