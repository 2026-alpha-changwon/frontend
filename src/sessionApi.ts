import { request } from './api.ts';
import { routes } from './integration.ts';
import type { Worker } from './model.ts';

interface AllowedRegion extends Worker {
  district_id?: string;
  district_name?: string;
}

export interface Session {
  user: Worker;
  role: 'WORKER' | 'ADMIN';
  organization: Worker;
  regions: AllowedRegion[];
  can_process_referrals: boolean;
  expires_at: string;
}

interface Account extends Worker {
  role: Session['role'];
  organization_id: string;
  organization_name: string;
  regions: AllowedRegion[];
  allowed_region_ids: string[];
  can_process_referrals: boolean;
  expires_at: string;
}

function hasIdentity(item: Worker) {
  return typeof item?.id === 'string' && item.id.length > 0
    && typeof item.name === 'string' && item.name.length > 0;
}

function sessionFrom(account: Account): Session {
  const organization = { id: account.organization_id, name: account.organization_name };
  if (!hasIdentity(account) || !hasIdentity(organization)
    || (account.role !== 'WORKER' && account.role !== 'ADMIN')
    || typeof account.can_process_referrals !== 'boolean'
    || !Array.isArray(account.allowed_region_ids)
    || !Array.isArray(account.regions) || !account.regions.every(hasIdentity)
    || typeof account.expires_at !== 'string' || !Number.isFinite(Date.parse(account.expires_at))) {
    throw new Error('계정 권한과 소속 정보를 확인할 수 없습니다.');
  }
  const allowed = new Set(account.allowed_region_ids);
  return {
    user: { id: account.id, name: account.name },
    role: account.role,
    organization,
    regions: account.regions.filter(region => allowed.has(region.id)),
    can_process_referrals: account.can_process_referrals,
    expires_at: account.expires_at
  };
}

export async function readSession(signal: AbortSignal) {
  return sessionFrom(await request<Account>(routes.session, undefined, signal));
}

export async function startSession(values: FormData) {
  const account = await request<Account>(routes.login, {
    login_id: values.get('login_id'),
    password: values.get('password')
  });
  return sessionFrom(account);
}

export function endSession() {
  return request<void>(routes.logout, undefined, undefined, 'POST');
}

export function assignmentPath(session: Session | undefined, organizationId: string, regionId: string) {
  if (session?.role !== 'ADMIN') return null;
  const params = new URLSearchParams();
  if (organizationId) params.set('organization_id', organizationId);
  if (regionId) params.set('region_id', regionId);
  return params.size ? routes.assignments + '?' + params : routes.assignments;
}
