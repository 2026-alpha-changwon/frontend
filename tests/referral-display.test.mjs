import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const first = {
  referral_id: '41b86278-48e7-4c72-b76c-66a03402d80d',
  client_name: '김가상',
  source_organization: { name: '발신 기관' },
  target_organization: { name: '수신 기관' },
  requested_at: '2026-12-06T23:30:00Z',
  due_date: '2026-12-09',
  requested_action: '전화 확인',
  reason: '연락 요청',
  status: 'REQUESTED',
  demo: true,
  events: []
};
const second = {
  ...first,
  referral_id: 'bfef7b14-45c2-4313-a62d-aaf44995c2b1',
  requested_at: '2026-12-07T12:15:00+09:00',
  requested_action: '방문 확인',
  reason: '방문 요청',
  status: 'IN_PROGRESS'
};

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
  plugins: [{
    name: 'referral-fixtures',
    load(id) {
      if (!id.endsWith('/src/serverShared.tsx')) return;
      return `
        export * from '/src/serverShared.tsx?original';
        const rows = ${JSON.stringify([first, second])};
        export const useResource = () => ({ value: rows });
        export function useData(path) {
          if (path === '/referrals/inbox?page=1' || path === '/clients/test/referrals?page=1') {
            return { value: { items: rows, total: rows.length } };
          }
          return { value: rows.find(row => path === '/referrals/' + row.referral_id) };
        }
      `;
    }
  }]
});
after(() => vite.close());

const { ReferralsPage, ClientReferrals } = await vite.ssrLoadModule('/src/ServerServices.tsx');
function render(view, props) {
  const html = renderToStaticMarkup(createElement(view, props));
  assert.doesNotMatch(html, /요청\s*번호/);
  for (const row of [first, second]) assert.ok(!html.includes(row.referral_id));
  return html;
}

test('보낸 요청과 수신함은 같은 이름의 요청도 기관과 요청 시각으로 구별한다', () => {
  for (const access of ['sent', 'inbox']) {
    const html = render(ReferralsPage, { access, clients: { value: [] }, revision: 0 });
    assert.match(html, /<th>대상자<\/th>/);
    assert.match(html, /김가상.*전화 확인.*2026-12-07 08:30.*희망 2026-12-09.*김가상.*방문 확인.*2026-12-07 12:15/s);
    assert.match(html, />요청<.*>진행</s);
    assert.equal(html.match(/aria-expanded="false"/g)?.length, 2);
    assert.match(html, access === 'inbox' ? /발신 기관.*상세 및 처리/s : /수신 기관.*상세</s);
  }
});

test('대상자 상세의 목록과 선택한 연계 요청에서 내부 번호를 표시하지 않는다', () => {
  const path = '/clients/test';
  assert.match(render(ClientReferrals, { path }), /전화 확인.*방문 확인/s);
  const html = render(ClientReferrals, { path, focus: second.referral_id });
  assert.match(html, /요청 사유 · 방문 요청.*요청 조치 · 방문 확인/s);
  assert.doesNotMatch(html, /연락 요청|처리 결과 저장/);
});
