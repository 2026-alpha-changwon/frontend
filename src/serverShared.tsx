import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from './integration';
import type { QueryMeta } from './model';
import { readCollection, request } from './api';

export { localTime, monday } from './model';
export { request };

export interface Remote<T> {
  value?: T;
  error?: string;
  meta?: QueryMeta;
}

// 필터가 바뀐 직후 이전 응답이 잠깐 보이지 않도록 요청 키도 함께 저장한다.
export function useResource<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): Remote<T> {
  const [state, setState] = useState<Remote<T> & { key: string }>();
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    if (key === null) {
      setState(undefined);
      return;
    }
    const control = new AbortController();
    const read = loadRef.current;
    queueMicrotask(async () => {
      if (control.signal.aborted) return;

      try {
        const value = await read(control.signal);
        if (!control.signal.aborted) setState({ key, value });
      } catch (e) {
        if (!control.signal.aborted) setState({ key, error: e instanceof Error ? e.message : '조회에 실패했습니다.' });
      }
    });
    return () => control.abort();
  }, [key]);

  return state?.key === key ? state : {};
}

export function useData<T>(path: string | null, revision: number) {
  return useResource<T>(path === null ? null : JSON.stringify([path, revision]), signal => request<T>(path!, undefined, signal));
}

export function useCollection<T>(path: string | null, revision: number) {
  const {
    value,
    error
  } = useResource(path === null ? null : JSON.stringify([path, revision]), signal => readCollection<T>(path!, signal));

  return {
    value: value?.items,
    error,
    meta: value && { queried_at: value.queried_at, data_mode: value.data_mode }
  };
}

export function Feedback({ error, retry }: { error?: string; retry: () => void }) {
  return error
    ? (
      <div className="connection-state" role="alert">
        <p>{error}</p>
        <button type="button" className="btn" onClick={retry}>다시 불러오기</button>
      </div>
    )
    : <p className="load-state" role="status">자료를 불러오는 중입니다…</p>;
}

export const PAGE_SIZE = 20;

export function Pages({ page, total, set }: { page: number; total: number; set: (n: number) => void }) {
  return (
    <div className="actions">
      <button className="btn" disabled={page <= 1} onClick={() => set(page - 1)}>이전</button>
      {page} / {Math.max(1, Math.ceil(total / PAGE_SIZE))}
      <button className="btn" disabled={page * PAGE_SIZE >= total} onClick={() => set(page + 1)}>다음</button>
    </div>
  );
}

export const pendingSelector = 'form[aria-busy="true"],[data-dirty="true"]';

export function canLeave(root: ParentNode = document, except?: HTMLElement) {
  const changes = Array.from(root.querySelectorAll(pendingSelector)).filter(node => node !== except);
  if (changes.some(node => node.getAttribute('aria-busy') === 'true')) return false;
  return !changes.length || window.confirm('저장하지 않은 입력이 사라집니다. 계속할까요?');
}

type Attempt = { payload: string; key: string };

export function attemptFor(path: string, body: object, previous?: Attempt): Attempt {
  const payload = JSON.stringify([path, body]);
  return previous?.payload === payload ? previous : { payload, key: crypto.randomUUID() };
}

interface FormProps<T> {
  path: string;
  build: (f: FormData) => object;
  done: (response: T, values: FormData) => void;
  label: string;
  children: ReactNode;
  conflict?: (resolve: () => void) => ReactNode;
}

export function SaveForm<T = unknown>({ path, build, done, label, children, conflict }: FormProps<T>) {
  const submission = useRef<Attempt | undefined>(undefined);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);

  function resolveConflict() {
    setStale(false);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || stale) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    if (!canLeave(form.closest('dialog') ?? document, form)) return;
    inFlight.current = true;
    form.dataset.dirty = 'true';
    setSaving(true);
    setError('');

    try {
      const body = build(values);
      const attempt = attemptFor(path, body, submission.current);
      submission.current = attempt;
      const saved = await request<T>(path, { ...body, request_key: attempt.key });
      submission.current = undefined;
      delete form.dataset.dirty;
      done(saved, values);
    } catch (cause) {
      if (cause instanceof ApiError && cause.conflict && conflict) setStale(true);
      setError(cause instanceof Error ? cause.message : '저장 실패');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <form
      aria-busy={saving}
      onChange={event => {
        event.currentTarget.dataset.dirty = 'true';
      }}
      onSubmit={submit}
    >
      <fieldset disabled={saving} className="record-fields">
        {children}
        {error && <p role="alert">{error}</p>}
        {stale && conflict?.(resolveConflict)}
        <button className="btn primary" disabled={stale}>{saving ? '저장 중…' : error ? '다시 저장' : label}</button>
      </fieldset>
    </form>
  );
}
