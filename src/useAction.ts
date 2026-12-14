import { useRef, useState } from 'react';

export function useAction(action: () => Promise<void>, fallbackMessage: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function run() {
    // 버튼이 비활성화되기 전의 연속 클릭도 한 번만 처리한다.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');

    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallbackMessage);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, error, run };
}
