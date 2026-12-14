import { addDays, clientPath, type Client, type HistoryEvent, type Referral } from './model.ts';
import { benefitTotals, inDates, type ClientEvent } from './reporting.ts';
import { readPages } from './api.ts';

export { readCollection, readPages, request } from './api.ts';
export { contactBody, type ContactSheet } from './contactPayload.ts';

const concurrentClients = 4;

async function forClients<T>(clients: Client[], read: (client: Client) => Promise<T>, signal: AbortSignal): Promise<T[]> {
  const results: T[] = [];
  for (let i = 0; i < clients.length; i += concurrentClients) {
    signal.throwIfAborted();
    results.push(...(await Promise.all(clients.slice(i, i + concurrentClients).map(read))));
  }
  return results;
}

export async function readSentReferrals(clients: Client[], signal: AbortSignal) {
  const batches = await forClients(clients, client => {
    return readPages<Referral>(clientPath(client.id) + '/referrals', signal);
  }, signal);
  return batches.flat().sort((a, b) => Date.parse(b.requested_at) - Date.parse(a.requested_at));
}

async function clientHistory(clients: Client[], from: string, to: string, signal: AbortSignal, benefitsOnly = false) {
  const filter = benefitsOnly ? 'event_type=BENEFIT&' : '';
  const query = '/history?' + filter + 'from_date=' + from + '&to_date=' + to;
  const batches = await forClients(clients, async client => {
    const events = await readPages<HistoryEvent>(clientPath(client.id) + query, signal);
    return events.map(event => ({ ...event, clientId: client.id, clientName: client.name }));
  }, signal);
  return batches.flat();
}

export async function readWeek(clients: Client[], week: string, signal: AbortSignal) {
  const events = await clientHistory(clients, week, addDays(week, 6), signal);
  const referrals = await readSentReferrals(clients, signal);
  return summarizeWeek(events, referrals, week);
}

export async function readBenefitMonth(clients: Client[], month: string, signal: AbortSignal) {
  const from = month + '-01';
  const nextMonth = new Date(from + 'T00:00:00Z');
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const to = addDays(nextMonth.toISOString().slice(0, 10), -1);
  const events = await clientHistory(clients, from, to, signal, true);
  return { month, ...benefitTotals(events, from, to) };
}

function hoursToAcceptance(start: number | undefined, acceptedAt: string | null) {
  if (start === undefined || !acceptedAt) return [];
  const hours = (Date.parse(acceptedAt) - start) / 3_600_000;
  return hours >= 0 ? [hours] : [];
}

export function summarizeWeek(events: ClientEvent[], referrals: Referral[], week: string) {
  const end = addDays(week, 6);
  const inWeek = (at: string | null) => inDates(at, week, end);
  const scoped = events.filter(e => inWeek(e.occurred_at));
  const contacts = scoped.filter(e => e.event_type === 'CONTACT').sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at));
  const successful = contacts.filter(c => c.detail.result === 'SUCCESS');
  const crises = successful.filter(c => c.detail.crisis_detected);
  const crisisTime = new Map(crises.map(c => [c.event_id, Date.parse(c.occurred_at)]));
  const handoffs = referrals.flatMap(referral => hoursToAcceptance(crisisTime.get(referral.contact_id), referral.accepted_at));
  const benefits = scoped.filter(e => e.event_type === 'BENEFIT');
  const requested = referrals.filter(r => inWeek(r.requested_at));
  const reasons = new Map<string, number>();
  for (const c of contacts.filter(c => c.detail.result !== 'SUCCESS' || c.detail.no_action_reason)) {
    const reason = c.detail.no_action_reason || '미기재';
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }

  return {
    contacts,
    visits: successful.filter(c => c.detail.channel === 'VISIT').length,
    calls: successful.filter(c => c.detail.channel === 'PHONE').length,
    confirmed: new Set(successful.map(c => c.clientId)).size,
    failures: contacts.length - successful.length,
    crises: crises.length,
    ...benefitTotals(scoped, week, end),
    benefits,
    referralRows: requested,
    reasons: [...reasons],
    requested: requested.length,
    completed: requested.filter(r => r.status === 'COMPLETED').length,
    completedThisWeek: referrals.filter(r => inWeek(r.completed_at)).length,
    unaccepted: requested.filter(r => !r.accepted_at && r.status === 'REQUESTED').length,
    handoffs,
    requestHours: requested.flatMap(referral => hoursToAcceptance(Date.parse(referral.requested_at), referral.accepted_at))
  };
}
