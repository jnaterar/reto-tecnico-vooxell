'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type AriaAttributes,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
} from 'react';
import { ArrowLeftIcon, ArrowRightIcon, CalendarIcon } from '../icons/index.js';
import styles from './DatePicker.module.css';

export interface DatePickerChangeEvent {
  readonly target: { readonly name: string; readonly value: string };
  readonly currentTarget: { readonly name: string; readonly value: string };
}

export interface DatePickerProps extends Pick<
  AriaAttributes,
  'aria-invalid' | 'aria-describedby' | 'aria-label' | 'aria-labelledby'
> {
  readonly id?: string;
  readonly name?: string;
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly onChange?: (event: DatePickerChangeEvent) => void;
  readonly onBlur?: (event: DatePickerChangeEvent) => void;
}

interface CalendarDateParts {
  readonly year: number;
  readonly month: number; // 1..12
  readonly day: number; // 1..31
}

interface CalendarCell {
  readonly key: string;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly iso: string;
  readonly isCurrentMonth: boolean;
}

const MONTH_NAMES_ES: readonly string[] = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const WEEKDAY_HEADERS_ES: readonly string[] = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year: number, month: number): number {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] ?? 30;
}

/** Algoritmo de Sakamoto: retorna 0 = Lunes .. 6 = Domingo sin usar zona horaria UTC. */
function getWeekdayMondayFirst(year: number, month: number, day: number): number {
  const offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const adjustedYear = month < 3 ? year - 1 : year;
  const sundayFirst =
    (adjustedYear +
      Math.floor(adjustedYear / 4) -
      Math.floor(adjustedYear / 100) +
      Math.floor(adjustedYear / 400) +
      (offsets[month - 1] ?? 0) +
      day) %
    7;
  return (sundayFirst + 6) % 7;
}

function parseIsoDate(raw: string): CalendarDateParts | null {
  const match = ISO_DATE_PATTERN.exec(raw.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    return null;
  }
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    return null;
  }
  return { year, month, day };
}

function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDisplayDate(parts: CalendarDateParts): string {
  const d = String(parts.day).padStart(2, '0');
  const m = String(parts.month).padStart(2, '0');
  const y = String(parts.year).padStart(4, '0');
  return `${d}-${m}-${y}`;
}

function getTodayParts(): CalendarDateParts {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
}

function shiftMonth(
  year: number,
  month: number,
  delta: -1 | 1,
): { readonly year: number; readonly month: number } {
  if (delta === -1) {
    return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  }
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

function buildMonthGrid(year: number, month: number): readonly CalendarCell[] {
  const firstWeekday = getWeekdayMondayFirst(year, month, 1);
  const daysInCurrent = getDaysInMonth(year, month);
  const prev = shiftMonth(year, month, -1);
  const daysInPrev = getDaysInMonth(prev.year, prev.month);
  const next = shiftMonth(year, month, 1);

  const cells: CalendarCell[] = [];

  for (let i = firstWeekday - 1; i >= 0; i -= 1) {
    const day = daysInPrev - i;
    const iso = formatIsoDate(prev.year, prev.month, day);
    cells.push({
      key: `prev-${iso}`,
      year: prev.year,
      month: prev.month,
      day,
      iso,
      isCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInCurrent; day += 1) {
    const iso = formatIsoDate(year, month, day);
    cells.push({
      key: `cur-${iso}`,
      year,
      month,
      day,
      iso,
      isCurrentMonth: true,
    });
  }

  const totalCells = cells.length <= 35 ? 35 : 42;
  let trailingDay = 1;
  while (cells.length < totalCells) {
    const iso = formatIsoDate(next.year, next.month, trailingDay);
    cells.push({
      key: `next-${iso}`,
      year: next.year,
      month: next.month,
      day: trailingDay,
      iso,
      isCurrentMonth: false,
    });
    trailingDay += 1;
  }

  return cells;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) {
    return;
  }
  if (typeof ref === 'function') {
    ref(value);
    return;
  }
  (ref as { current: T | null }).current = value;
}

export function DatePicker({
  id,
  name = '',
  value,
  defaultValue,
  placeholder = 'Selecciona una fecha',
  disabled = false,
  className,
  ref,
  onChange,
  onBlur,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: DatePickerProps): ReactElement {
  const generatedId = useId();
  const dialogId = `${id ?? generatedId}-calendar`;

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(defaultValue ?? '');
  const currentValue = isControlled ? value : internalValue;

  const parsedSelected = useMemo(() => parseIsoDate(currentValue), [currentValue]);
  const today = useMemo(() => getTodayParts(), []);
  const todayIso = formatIsoDate(today.year, today.month, today.day);

  const [isOpen, setIsOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(() => parsedSelected?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState<number>(() => parsedSelected?.month ?? today.month);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const currentValueRef = useRef<string>(currentValue);
  currentValueRef.current = currentValue;

  const createSyntheticEvent = useCallback(
    (nextValue: string): DatePickerChangeEvent => ({
      target: { name, value: nextValue },
      currentTarget: { name, value: nextValue },
    }),
    [name],
  );

  const handleTriggerRef = useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (node) {
        Object.defineProperty(node, 'value', {
          configurable: true,
          get: () => currentValueRef.current,
          set: (nextRaw: unknown) => {
            const nextVal = nextRaw === undefined || nextRaw === null ? '' : String(nextRaw);
            if (!isControlled && nextVal !== currentValueRef.current) {
              currentValueRef.current = nextVal;
              setInternalValue(nextVal);
            }
          },
        });
      }
      assignRef(ref, node);
    },
    [isControlled, ref],
  );

  const openCalendar = useCallback(() => {
    if (disabled) {
      return;
    }
    const base = parseIsoDate(currentValueRef.current) ?? today;
    setViewYear(base.year);
    setViewMonth(base.month);
    setIsOpen(true);
  }, [disabled, today]);

  const closeCalendar = useCallback((restoreFocus: boolean) => {
    setIsOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const commitDate = useCallback(
    (iso: string) => {
      if (!isControlled) {
        currentValueRef.current = iso;
        setInternalValue(iso);
      }
      onChange?.(createSyntheticEvent(iso));
      closeCalendar(true);
    },
    [closeCalendar, createSyntheticEvent, isControlled, onChange],
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !wrapperRef.current?.contains(target)) {
        closeCalendar(false);
        onBlur?.(createSyntheticEvent(currentValueRef.current));
      }
    };

    const handleDocumentKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCalendar(true);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleDocumentKeyDown);
    };
  }, [closeCalendar, createSyntheticEvent, isOpen, onBlur]);

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) {
      return;
    }
    if (!isOpen && (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown')) {
      event.preventDefault();
      openCalendar();
    }
  };

  const monthCells = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthLabel = `${MONTH_NAMES_ES[viewMonth - 1] ?? ''} ${viewYear}`;
  const triggerClassName = [styles.trigger, isOpen ? styles.triggerOpen : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={wrapperRef} className={styles.wrapper}>
      <button
        ref={handleTriggerRef}
        id={id}
        name={name || undefined}
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls={isOpen ? dialogId : undefined}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        className={triggerClassName}
        onClick={() => {
          if (isOpen) {
            closeCalendar(false);
          } else {
            openCalendar();
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        onBlur={(event) => {
          const nextFocused = event.relatedTarget;
          if (nextFocused instanceof Node && wrapperRef.current?.contains(nextFocused)) {
            return;
          }
          onBlur?.(createSyntheticEvent(currentValueRef.current));
        }}
      >
        <span className={parsedSelected ? styles.valueText : styles.placeholderText}>
          {parsedSelected ? formatDisplayDate(parsedSelected) : placeholder}
        </span>
        <CalendarIcon className={styles.icon} aria-hidden="true" />
      </button>

      {isOpen ? (
        <div
          id={dialogId}
          role="dialog"
          aria-modal="false"
          aria-label="Selector de fecha"
          className={styles.popover}
        >
          <div className={styles.header}>
            <button
              type="button"
              className={styles.navButton}
              aria-label="Mes anterior"
              onClick={() => {
                const prev = shiftMonth(viewYear, viewMonth, -1);
                setViewYear(prev.year);
                setViewMonth(prev.month);
              }}
            >
              <ArrowLeftIcon aria-hidden="true" />
            </button>
            <span className={styles.monthTitle} aria-live="polite">
              {monthLabel}
            </span>
            <button
              type="button"
              className={styles.navButton}
              aria-label="Mes siguiente"
              onClick={() => {
                const next = shiftMonth(viewYear, viewMonth, 1);
                setViewYear(next.year);
                setViewMonth(next.month);
              }}
            >
              <ArrowRightIcon aria-hidden="true" />
            </button>
          </div>

          <div className={styles.weekdays} aria-hidden="true">
            {WEEKDAY_HEADERS_ES.map((dayName) => (
              <span key={dayName} className={styles.weekday}>
                {dayName}
              </span>
            ))}
          </div>

          <div className={styles.grid}>
            {monthCells.map((cell) => {
              const isSelected = cell.iso === currentValue;
              const isToday = cell.iso === todayIso;
              const dayClassName = [
                styles.dayButton,
                !cell.isCurrentMonth ? styles.dayOutside : '',
                isToday ? styles.dayToday : '',
                isSelected ? styles.daySelected : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={cell.key}
                  type="button"
                  className={dayClassName}
                  aria-label={`${cell.day} de ${MONTH_NAMES_ES[cell.month - 1] ?? ''} de ${cell.year}`}
                  aria-pressed={isSelected}
                  onClick={() => commitDate(cell.iso)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className={styles.footer}>
            <button
              type="button"
              className={styles.todayButton}
              onClick={() => commitDate(todayIso)}
            >
              Hoy
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
