import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seed, TODAY, NOW, WEEK, score } from '../src/model.ts';
import { applyCommand, weeklyContacts } from '../src/workspace.ts';
import { screenBenefits } from '../src/screening.ts';
import { nextReview, referralSuggestions } from '../src/careRules.ts';

test('PDF examples: pre-application, confirmed receipt, unknown identity data and one-month year boundary',()=>{
  const {clients}=seed();
  const pension=c=>screenBenefits(c,TODAY).find(b=>b.id==='pension');
  assert.match(pension(clients[1]).timing,/2026-10-01/);
  assert.equal(pension(clients[1]).flag,'사전 신청 확인');
  assert.equal(pension(clients[0]).actionable,false);
  assert.equal(pension(clients[2]).flag,'자료 확인');
  assert.match(pension({...clients[1],birthDate:'1962-01-20'}).timing,/2026-12-01/);
  assert.equal(pension({...clients[1],birthDate:'1961-02-30'}).flag,'자료 확인');
});

test('confirmed receipt and held stages cannot regress, including locally stored demo data',()=>{
  const state=seed();
  assert.throws(()=>applyCommand(state,{kind:'benefit',clientId:'CW-001',benefitId:'pension',status:'안내 완료'}),/이전 단계/);
  const change=(s,status,note)=>applyCommand(s,{kind:'benefit',clientId:'CW-002',benefitId:'pension',status,note});
  const held=change(change(state,'신청 지원'),'보류','서류 확인');
  assert.throws(()=>change(held,'안내 완료'),/이전 단계/);
  assert.equal(change(held,'신청 지원').clients[1].pensionReceipt,'미수급');
});

test('alert recalculates risk without reverting a confirmed plan or zeroing a failed fetch',()=>{
  const initial=seed();
  const none=applyCommand(initial,{kind:'alert',mode:'없음'});
  assert.ok(score(none.clients[0])<score(initial.clients[0]));
  assert.equal(none.queue[0].schedule,initial.queue[0].schedule);
  assert.equal(none.queue[0].channel,initial.queue[0].channel);
  assert.equal(score(applyCommand(initial,{kind:'alert',mode:'수집 실패'}).clients[0]),score(initial.clients[0]));
});

test('field record links benefit action, care interval and suggested referral; preserves separate success counts',()=>{
  const input={kind:'contact',clientId:'CW-002',id:'field-a',values:{at:NOW,channel:'방문',result:'확인 완료',answers:{'낙상 위험':'위험 발견'},crisis:true,notes:'가상 사례',nextCheck:'2026-10-29',noAction:'',benefitAction:{id:'pension',action:'신청 지원'}}};
  const state=applyCommand(seed(),input), c=state.clients[1];
  assert.equal(c.nextCheck,'2026-10-29');
  assert.equal(c.recommendedNextCheck,'2026-10-25');
  assert.equal(state.queue.find(q=>q.clientId===c.id).execution,'확인 완료');
  assert.ok(state.benefitEvents.some(e=>e.clientId===c.id&&e.status==='신청 지원'));
  assert.equal(referralSuggestions(state.contacts[0])[0].department,'가상 보건소 방문건강팀');
  assert.equal(weeklyContacts(state.contacts,new Set([c.id]),WEEK).visits,1);
  assert.equal(nextReview(NOW,c,true),c.recommendedNextCheck);
});

test('public source snapshot reconciles 8 dongs, facility records and population totals',()=>{
  const data=JSON.parse(readFileSync(new URL('../src/public-regions.json',import.meta.url),'utf8'));
  assert.equal(data.dongs.length,8);assert.equal(data.facilities.length,117);
  assert.equal(data.dongs.reduce((a,b)=>a+b.total,0),243777);
  assert.equal(data.dongs.reduce((a,b)=>a+b.older,0),33357);
  assert.equal(new Set(data.facilities.map(r=>r.id)).size,117);
  assert.ok(data.facilities.every(f=>data.dongs.some(d=>d.name===f.dong)&&f.address));
});
