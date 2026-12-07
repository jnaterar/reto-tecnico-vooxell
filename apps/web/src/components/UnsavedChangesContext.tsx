'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ConfirmDialog } from './ConfirmDialog';

interface DraftState {
  readonly isDirty: boolean;
  readonly isSubmitting: boolean;
}

interface UnsavedChangesContextValue {
  readonly hasUnsavedChanges: boolean;
  readonly isSubmitting: boolean;
  readonly setDraftState: (state: DraftState) => void;
  readonly requestDiscardConfirmation: (onConfirmed: () => void) => void;
}

const INITIAL_DRAFT_STATE: DraftState = {
  isDirty: false,
  isSubmitting: false,
};

const UnsavedChangesContext = createContext<UnsavedChangesContextValue | null>(null);

export function UnsavedChangesProvider({ children }: { readonly children: ReactNode }) {
  const [draftState, setDraftStateInternal] = useState<DraftState>(INITIAL_DRAFT_STATE);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  // Mantener refs sincronizadas para evitar carreras en clics rápidos o tras reset() + push().
  const draftStateRef = useRef<DraftState>(INITIAL_DRAFT_STATE);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const setDraftState = useCallback((next: DraftState) => {
    const prev = draftStateRef.current;
    if (prev.isDirty === next.isDirty && prev.isSubmitting === next.isSubmitting) {
      return;
    }
    draftStateRef.current = next;
    setDraftStateInternal(next);
  }, []);

  const requestDiscardConfirmation = useCallback((onConfirmed: () => void) => {
    if (draftStateRef.current.isSubmitting) {
      return;
    }
    if (!draftStateRef.current.isDirty) {
      onConfirmed();
      return;
    }
    pendingActionRef.current = onConfirmed;
    setIsDialogOpen(true);
  }, []);

  const handleCancel = useCallback(() => {
    pendingActionRef.current = null;
    setIsDialogOpen(false);
  }, []);

  const handleConfirm = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setIsDialogOpen(false);
    action?.();
  }, []);

  const value = useMemo<UnsavedChangesContextValue>(
    () => ({
      hasUnsavedChanges: draftState.isDirty,
      isSubmitting: draftState.isSubmitting,
      setDraftState,
      requestDiscardConfirmation,
    }),
    [draftState.isDirty, draftState.isSubmitting, setDraftState, requestDiscardConfirmation],
  );

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <ConfirmDialog
        isOpen={isDialogOpen}
        title="¿Descartar los cambios?"
        description="Tienes cambios sin guardar en el borrador actual. Si continúas, se perderán y no se podrá recuperar lo editado."
        cancelLabel="Seguir editando"
        confirmLabel="Descartar y continuar"
        onCancel={handleCancel}
        onConfirm={handleConfirm}
      />
    </UnsavedChangesContext.Provider>
  );
}

export function useUnsavedChanges(): UnsavedChangesContextValue {
  const context = useContext(UnsavedChangesContext);
  if (!context) {
    throw new Error('useUnsavedChanges debe utilizarse dentro de UnsavedChangesProvider.');
  }
  return context;
}
