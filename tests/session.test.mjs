import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { request } from '../src/api.ts';
import { expiredEvent } from '../src/integration.ts';
import { assignmentPath, endSession, readSession, startSession } from '../src/sessionApi.ts';

const region = { id: 'area-1', name: '석전동', district_id: 'gu-1', district_name: '마산회원구' };
const account = {
  id: 'account-1', name: '예시 담당자', role: 'WORKER',
  organization_id: 'org-1', organization_name: '예시 기관',
  can_process_referrals: false, allowed_region_ids: [region.id], regions: [region],
  expires_at: '2099-01-01T21:00:00+09:00'
};

test('로그인과 세션 복구는 같은 사용자 정보를 반환하고 로그아웃에는 본문이 없다', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ path: new URL(url, 'https://example.test').pathname, ...options });
    return calls.length === 3
      ? new Response(null, { status: 204 })
      : Response.json({ data: account, error: null });
  });
  const values = new FormData();
  values.set('login_id', 'fixture');
  values.set('password', ' test value ');
  values.set('role', 'ADMIN');
  const signedIn = await startSession(values);
  const restored = await readSession(new AbortController().signal);
  assert.deepEqual(signedIn, restored);
  assert.deepEqual(restored, {
    user: { id: account.id, name: account.name },
    role: 'WORKER',
    organization: { id: account.organization_id, name: account.organization_name },
    regions: [region],
    can_process_referrals: false,
    expires_at: account.expires_at
  });
  await endSession();
  assert.deepEqual(calls.map(c => [c.method, c.path, c.credentials]), [
    ['POST', '/auth/login', 'include'],
    ['GET', '/auth/me', 'include'],
    ['POST', '/auth/logout', 'include']
  ]);
  assert.deepEqual(JSON.parse(calls[0].body), { login_id: 'fixture', password: ' test value ' });
  assert.equal(calls[1].body, undefined);
  assert.equal(calls[2].body, undefined);
});

test('지원하지 않는 역할과 잘못된 처리 권한은 세션으로 사용하지 않는다', async t => {
  let data = { ...account, role: 'RECEIVER' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data, error: null }));
  const { signal } = new AbortController();
  await assert.rejects(readSession(signal), /권한/);
  data = { ...account, can_process_referrals: 'false' };
  await assert.rejects(readSession(signal), /권한/);
});

test('세션 확인과 로그인 실패는 만료 알림 없이 처리하고 업무 요청의 401만 알린다', async t => {
  const browser = new EventTarget();
  const expired = t.mock.fn();
  browser.addEventListener(expiredEvent, expired);
  globalThis.window = browser;
  t.after(() => { delete globalThis.window; });
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    data: null, error: { code: 'AUTH_REQUIRED', message: '인증이 필요합니다.' }
  }, { status: 401 }));
  await assert.rejects(readSession(new AbortController().signal), { status: 401 });
  await assert.rejects(startSession(new FormData()), { status: 401 });
  assert.equal(expired.mock.callCount(), 0);
  await assert.rejects(request('/dashboard'), { status: 401 });
  assert.equal(expired.mock.callCount(), 1);
});

test('배정 조회는 관리자에게만 열리고 허용된 기관과 동을 서버 필터로 지정한다', () => {
  assert.equal(assignmentPath(undefined, '', ''), null);
  assert.equal(assignmentPath(account, '', ''), null);
  const admin = { role: 'ADMIN', organization: { id: 'org-1', name: '예시 기관' }, regions: [region] };
  assert.equal(assignmentPath(admin, '', ''), '/admin/assignments');
  assert.equal(assignmentPath(admin, '', region.id), '/admin/assignments?region_id=area-1');
  assert.equal(assignmentPath(admin, 'org-1', region.id), '/admin/assignments?organization_id=org-1&region_id=area-1');
});

test('담당자별 배정 인원과 서버가 중복을 제거한 전체 인원을 구분한다', async t => {
  const data = {
    organization_id: account.organization_id, organization_name: account.organization_name,
    regions: [region], queried_at: '2026-12-14T11:00:00+09:00', assigned_count: 8,
    items: ['담당자 가', '담당자 나'].map((name, index) => ({
      worker_id: String(index), worker_name: name, region_id: region.id, region_name: region.name, assigned_count: 5
    }))
  };
  const vite = await createServer({
    configFile: false, envFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    plugins: [{
      name: 'assignment-fixture',
      load(id) {
        if (!id.endsWith('/src/serverShared.tsx')) return;
        return `
          export * from '/src/serverShared.tsx?original';
          export const useData = path => path === '/admin/assignments' ? { value: ${JSON.stringify(data)} } : {};
        `;
      }
    }]
  });
  t.after(() => vite.close());
  const { Assignments } = await vite.ssrLoadModule('/src/Session.tsx');
  const session = { role: 'ADMIN', organization: { id: 'org-1', name: '예시 기관' }, regions: [region] };
  const html = renderToStaticMarkup(createElement(Assignments, { session, revision: 0 }));
  assert.match(html, /배정 대상자 8명/);
  assert.equal(html.match(/data-label="배정 인원">5명/g)?.length, 2);
  assert.match(html, /예시 기관.*담당자 가.*석전동.*담당자 나/s);
});
