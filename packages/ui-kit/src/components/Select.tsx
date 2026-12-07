'use client';

import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type AriaAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { CheckIcon, ChevronDownIcon } from '../icons/index.js';
import styles from './Select.module.css';

export interface SelectOptionItem {
  readonly value: string;
  readonly label: string;
  readonly disabled: boolean;
}

export interface SelectChangeEvent {
  readonly target: { readonly name: string; readonly value: string };
  readonly currentTarget: { readonly name: string; readonly value: string };
}

export interface SelectProps extends Pick<
  AriaAttributes,
  'aria-invalid' | 'aria-describedby' | 'aria-label' | 'aria-labelledby'
> {
  readonly id?: string;
  readonly name?: string;
  readonly value?: string | number | readonly string[];
  readonly defaultValue?: string | number | readonly string[];
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly onChange?: (event: SelectChangeEvent) => void;
  readonly onBlur?: (event: SelectChangeEvent) => void;
}

function extractTextContent(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextContent).join('');
  }
  if (isValidElement<{ readonly children?: ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return '';
}

function extractOptions(children: ReactNode): SelectOptionItem[] {
  const result: SelectOptionItem[] = [];
  for (const child of Children.toArray(children)) {
    if (
      !isValidElement<{
        readonly value?: string | number | readonly string[];
        readonly disabled?: boolean;
        readonly children?: ReactNode;
      }>(child)
    ) {
      continue;
    }
    if (child.type !== 'option') {
      continue;
    }
    const label = extractTextContent(child.props.children);
    const rawValue = child.props.value;
    const value =
      rawValue === undefined
        ? label
        : Array.isArray(rawValue)
          ? String(rawValue[0] ?? '')
          : String(rawValue);
    result.push({
      value,
      label,
      disabled: Boolean(child.props.disabled),
    });
  }
  return result;
}

function normalizePropValue(
  raw: string | number | readonly string[] | undefined,
): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (Array.isArray(raw)) {
    return String(raw[0] ?? '');
  }
  return String(raw);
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

function findNextEnabledIndex(
  options: readonly SelectOptionItem[],
  startIndex: number,
  direction: 1 | -1,
): number {
  if (options.length === 0) {
    return -1;
  }
  let index = startIndex;
  for (let step = 0; step < options.length; step += 1) {
    index = (index + direction + options.length) % options.length;
    if (!options[index]?.disabled) {
      return index;
    }
  }
  return -1;
}

function findFirstEnabledIndex(options: readonly SelectOptionItem[]): number {
  return options.findIndex((option) => !option.disabled);
}

function findLastEnabledIndex(options: readonly SelectOptionItem[]): number {
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (!options[index]?.disabled) {
      return index;
    }
  }
  return -1;
}

export function Select({
  id,
  name = '',
  value,
  defaultValue,
  disabled = false,
  className,
  children,
  ref,
  onChange,
  onBlur,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: SelectProps): ReactElement {
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;

  const options = useMemo(() => extractOptions(children), [children]);
  const controlledValue = normalizePropValue(value);
  const initialDefault = normalizePropValue(defaultValue) ?? options[0]?.value ?? '';
  const isControlled = controlledValue !== undefined;

  const [internalValue, setInternalValue] = useState<string>(initialDefault);
  const selectedValue = isControlled ? controlledValue : internalValue;

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const currentValueRef = useRef<string>(selectedValue);
  currentValueRef.current = selectedValue;

  const selectedIndex = options.findIndex((option) => option.value === selectedValue);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const createSyntheticEvent = useCallback(
    (nextValue: string): SelectChangeEvent => ({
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

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setIsOpen(false);
    setHighlightedIndex(-1);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = useCallback(
    (preferredIndex?: number) => {
      if (disabled || options.length === 0) {
        return;
      }
      const fallbackIndex =
        selectedIndex >= 0 && !options[selectedIndex]?.disabled
          ? selectedIndex
          : findFirstEnabledIndex(options);
      const targetIndex =
        preferredIndex !== undefined &&
        preferredIndex >= 0 &&
        preferredIndex < options.length &&
        !options[preferredIndex]?.disabled
          ? preferredIndex
          : fallbackIndex;

      setIsOpen(true);
      setHighlightedIndex(targetIndex);
    },
    [disabled, options, selectedIndex],
  );

  const selectOption = useCallback(
    (option: SelectOptionItem) => {
      if (option.disabled) {
        return;
      }
      if (!isControlled) {
        currentValueRef.current = option.value;
        setInternalValue(option.value);
      }
      onChange?.(createSyntheticEvent(option.value));
      closeMenu(true);
    },
    [closeMenu, createSyntheticEvent, isControlled, onChange],
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !wrapperRef.current?.contains(target)) {
        closeMenu(false);
        onBlur?.(createSyntheticEvent(currentValueRef.current));
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [closeMenu, createSyntheticEvent, isOpen, onBlur]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) {
      return;
    }
    optionRefs.current[highlightedIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) {
      return;
    }

    if (!isOpen) {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp'
      ) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        const nextIndex = findNextEnabledIndex(
          options,
          highlightedIndex < 0 ? -1 : highlightedIndex,
          1,
        );
        if (nextIndex >= 0) {
          setHighlightedIndex(nextIndex);
        }
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const prevIndex = findNextEnabledIndex(
          options,
          highlightedIndex < 0 ? 0 : highlightedIndex,
          -1,
        );
        if (prevIndex >= 0) {
          setHighlightedIndex(prevIndex);
        }
        break;
      }
      case 'Home': {
        event.preventDefault();
        const firstIndex = findFirstEnabledIndex(options);
        if (firstIndex >= 0) {
          setHighlightedIndex(firstIndex);
        }
        break;
      }
      case 'End': {
        event.preventDefault();
        const lastIndex = findLastEnabledIndex(options);
        if (lastIndex >= 0) {
          setHighlightedIndex(lastIndex);
        }
        break;
      }
      case 'Enter':
      case ' ': {
        event.preventDefault();
        const option = options[highlightedIndex];
        if (option && !option.disabled) {
          selectOption(option);
        } else {
          closeMenu(true);
        }
        break;
      }
      case 'Escape': {
        event.preventDefault();
        closeMenu(true);
        break;
      }
      case 'Tab': {
        closeMenu(false);
        onBlur?.(createSyntheticEvent(currentValueRef.current));
        break;
      }
      default:
        break;
    }
  };

  const triggerClassName = [styles.trigger, isOpen ? styles.triggerOpen : '', className]
    .filter(Boolean)
    .join(' ');

  const activeDescendantId =
    isOpen && highlightedIndex >= 0 ? `${listboxId}-option-${highlightedIndex}` : undefined;

  return (
    <div ref={wrapperRef} className={styles.wrapper}>
      <button
        ref={handleTriggerRef}
        id={id}
        name={name || undefined}
        type="button"
        role="combobox"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={activeDescendantId}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        className={triggerClassName}
        onClick={() => {
          if (isOpen) {
            closeMenu(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          const nextFocused = event.relatedTarget;
          if (nextFocused instanceof Node && wrapperRef.current?.contains(nextFocused)) {
            return;
          }
          onBlur?.(createSyntheticEvent(currentValueRef.current));
        }}
      >
        <span className={selectedOption ? styles.valueText : styles.placeholderText}>
          {selectedOption?.label ?? ''}
        </span>
        <ChevronDownIcon
          className={isOpen ? `${styles.icon} ${styles.iconOpen}` : styles.icon}
          aria-hidden="true"
        />
      </button>

      {isOpen ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel ?? 'Opciones'}
          className={styles.popover}
        >
          {options.map((option, index) => {
            const isSelected = option.value === selectedValue;
            const isHighlighted = index === highlightedIndex;
            const optionClassName = [
              styles.option,
              isSelected ? styles.optionSelected : '',
              isHighlighted ? styles.optionHighlighted : '',
              option.disabled ? styles.optionDisabled : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <button
                key={`${option.value}-${index}`}
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={option.disabled}
                tabIndex={-1}
                className={optionClassName}
                onMouseEnter={() => {
                  if (!option.disabled) {
                    setHighlightedIndex(index);
                  }
                }}
                onMouseDown={(event) => {
                  // Evitar que el trigger pierda el foco antes de completar la selección.
                  event.preventDefault();
                }}
                onClick={() => selectOption(option)}
              >
                <span className={styles.optionLabel}>{option.label}</span>
                {isSelected ? <CheckIcon className={styles.checkIcon} aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
