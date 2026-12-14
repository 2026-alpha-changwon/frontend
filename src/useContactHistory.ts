import type { HistoryEvent } from './model';
import { useCollection } from './serverShared';

export type Contact = Extract<HistoryEvent, { event_type: 'CONTACT' }>;

export function useContactHistory(path: string | null, revision: number) {
  const url = path ? path + '/history?event_type=CONTACT' : null;
  const { value, error } = useCollection<HistoryEvent>(url, revision);

  return {
    value: value?.filter((event): event is Contact => event.event_type === 'CONTACT'),
    error
  };
}
