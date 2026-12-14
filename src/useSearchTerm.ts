import { useEffect, useState } from 'react';

export function useSearchTerm(value: string) {
  const [term, setTerm] = useState(value.trim());
  useEffect(() => {
    const id = setTimeout(() => setTerm(value.trim()), 250);
    return () => clearTimeout(id);
  }, [value]);
  return term;
}
