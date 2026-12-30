import { useState } from "react";

/** State that is kept in local storage between launches. */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(key);
    return stored === null ? initial : JSON.parse(stored);
  });
  const store = (next: T) => {
    localStorage.setItem(key, JSON.stringify(next));
    setValue(next);
  };
  return [value, store] as const;
}
