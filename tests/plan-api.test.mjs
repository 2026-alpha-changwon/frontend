import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: 'custom',
  plugins: [{
    name: 'capture-plan-requests',
    load(id) {
      if (id.endsWith('/src/serverShared.tsx')) return `
        export * from '/src/serverShared.tsx?original';
        export let form;
        export function SaveForm(props) {
          form = props;
          return props.children;
        }
      `;
      if (id.endsWith('/src/useAction.ts')) return `
        export let run;
        export function useAction(callback) {
          run = callback;
          return { run, busy: false };
        }
      `;
    }
  }]
});
after(() => vite.close());

const { GeneratePlans, Review, ReviewEvidence } = await vite.ssrLoadModule('/src/PlanReview.tsx');
const { ClientList, PlansPage } = await vite.ssrLoadModule('/src/CaseLists.tsx');
const shared = await vite.ssrLoadModule('/src/serverShared.tsx');
const action = await vite.ssrLoadModule('/src/useAction.ts');
const html = (component, props) => renderToStaticMarkup(createElement(component, props));
const week = '2026-12-14';
const plan = {
  plan_id: 'selected-plan', version: 3, channel: 'VISIT', recommended_channel: 'VISIT',
  client_name: '테스트', review_status: 'RECOMMENDED'
};

test('대상자와 주간 계획은 배정 사례가 없어도 허용된 시범 동 ID를 사용한다', () => {
  const props = {
    week, clients: { value: [] }, plans: { value: [] },
    pilotRegions: [{ id: 'pilot-id', district_name: '성산구', name: '사파동' }]
  };
  for (const view of [ClientList, PlansPage]) {
    assert.match(html(view, props), /<option value="pilot-id">성산구 사파동<\/option>/);
  }
});

test('계획 확정 시에만 담당자 직접 검토 여부를 보내고, 일정 변경 시에는 보내지 않는다', () => {
  const values = new FormData();
  values.set('at', '2026-12-15T09:30');
  html(Review, { p: plan });
  assert.equal(shared.form.path, '/plans/selected-plan/review');
  assert.deepEqual(shared.form.build(values), {
    expected_version: 3, action: 'CONFIRM', channel: 'VISIT',
    scheduled_at: '2026-12-15T00:30:00.000Z', reason: null, evidence_reviewed: false
  });
  values.set('evidence_reviewed', 'on');
  assert.equal(shared.form.build(values).evidence_reviewed, true);
  const result = html(Review, { p: { ...plan, review_status: 'CONFIRMED' } });
  assert.doesNotMatch(result, /name="evidence_reviewed"/);
  const changed = shared.form.build(values);
  assert.equal(changed.action, 'RESCHEDULE');
  assert.ok(!('evidence_reviewed' in changed));
});

test('추천 검토 결과에는 확인 가능한 담당자 이름과 한국 시각을 표시하고 내부 ID는 감춘다', () => {
  const evidence_review = {
    reviewed: true, reviewer_id: 'internal-worker', reviewed_at: '2026-12-13T16:10:00Z',
    recommendation_version: 2
  };
  const props = { plan: { ...plan, evidence_review } };
  assert.doesNotMatch(html(ReviewEvidence, props), /internal-worker/);
  props.workers = [{ id: 'internal-worker', name: '테스트 담당자' }];
  assert.match(html(ReviewEvidence, props), /근거 검토 완료 · 테스트 담당자 · 2026-12-14 01:10 · 추천 버전 2/);
});

test('주간 생성의 네트워크 재시도는 동일한 키를 쓰고 성공 이후에는 새 키를 쓴다', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    if (requests.length === 1) throw new TypeError('offline');
    return Response.json({ data: { created_count: 1, refreshed_count: 0, preserved_count: 0, skipped_ambiguous_count: 0 } });
  });
  html(GeneratePlans, { week, onGenerated() {} });
  await assert.rejects(action.run());
  await action.run();
  await action.run();
  assert.match(requests[0].url, /\/plans\/generate$/);
  assert.equal(requests[0].body.week_start, week);
  assert.ok(requests[0].body.request_key);
  assert.deepEqual(requests[0], requests[1]);
  assert.notEqual(requests[1].body.request_key, requests[2].body.request_key);
});
