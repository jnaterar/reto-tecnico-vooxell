'use client';

import { useEffect, useRef, useState } from 'react';
import { Input } from '@promotion-console/ui-kit';
import styles from './SearchInput.module.css';

export interface SearchInputProps {
  readonly id: string;
  readonly value: string;
  readonly placeholder: string;
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly debounceMs?: number;
  readonly onSearchChange: (nextValue: string) => void;
}

export function SearchInput({
  id,
  value,
  placeholder,
  ariaLabel,
  disabled = false,
  debounceMs = 300,
  onSearchChange,
}: SearchInputProps) {
  const [draft, setDraft] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestCallbackRef = useRef(onSearchChange);

  if (value !== prevValue) {
    setPrevValue(value);
    setDraft(value);
  }

  useEffect(() => {
    latestCallbackRef.current = onSearchChange;
  }, [onSearchChange]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const clearPendingTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const commitImmediately = (nextValue: string) => {
    clearPendingTimer();
    latestCallbackRef.current(nextValue.trim());
  };

  const handleChange = (nextValue: string) => {
    setDraft(nextValue);
    clearPendingTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      latestCallbackRef.current(nextValue.trim());
    }, debounceMs);
  };

  const handleClear = () => {
    setDraft('');
    commitImmediately('');
  };

  return (
    <div className={styles.wrapper}>
      <Input
        id={id}
        type="search"
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        className={draft.length > 0 ? `${styles.input} ${styles.inputWithClear}` : styles.input}
        onChange={(event) => handleChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commitImmediately(draft);
          } else if (event.key === 'Escape' && draft.length > 0) {
            event.preventDefault();
            handleClear();
          }
        }}
      />
      {draft.length > 0 ? (
        <button
          type="button"
          className={styles.clearButton}
          aria-label="Limpiar búsqueda"
          disabled={disabled}
          onClick={handleClear}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}
