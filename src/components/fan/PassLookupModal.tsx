import { useEffect, useRef, useState } from 'react';
import { ArrowRight, QrCode, X } from 'lucide-react';
import { navigateTo, ROLE_SEED_STORAGE_KEY } from '@/api/client';

export interface PassLookupModalProps {
  open: boolean;
  onClose: () => void;
}

export function PassLookupModal({ open, onClose }: PassLookupModalProps) {
  const [rawCode, setRawCode] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setValidationError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = rawCode.trim().toUpperCase();
    if (!normalized) {
      setValidationError('Introdu codul de pe rezervare (ex. E892).');
      return;
    }

    if (normalized === 'E892') {
      try {
        window.sessionStorage.setItem(ROLE_SEED_STORAGE_KEY, 'E892');
      } catch {
        // Ignore storage errors in restricted contexts
      }
    }

    onClose();
    navigateTo(`/app/pass/${encodeURIComponent(normalized)}`);
  };

  return (
    <div
      id="pass-lookup-modal"
      data-testid="pass-lookup-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pass-lookup-title"
      className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6"
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-white/15 bg-[#111622] p-5 text-[#F8FAFC] shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#171E2E] text-[#3B82F6]">
              <QrCode className="h-4 w-4" strokeWidth={2} />
            </span>
            <div>
              <h2
                id="pass-lookup-title"
                className="text-base font-semibold tracking-[-0.02em] text-[#F8FAFC]"
              >
                Deschide Pass-ul tău
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Introdu codul din 4 caractere asociat rezervării.
              </p>
            </div>
          </div>

          <button
            id="pass-lookup-close-btn"
            data-testid="pass-lookup-close-btn"
            type="button"
            onClick={onClose}
            aria-label="Închide fereastra"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/10 bg-[#171E2E] text-[#94A3B8] transition-colors hover:border-white/20 hover:text-[#F8FAFC] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="pass-lookup-input"
              className="block text-xs font-medium text-[#94A3B8]"
            >
              Cod Pass
            </label>
            <input
              ref={inputRef}
              id="pass-lookup-input"
              data-testid="pass-lookup-input"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={12}
              value={rawCode}
              onChange={(e) => {
                setRawCode(e.target.value.toUpperCase());
                if (validationError) setValidationError(null);
              }}
              placeholder="E892"
              className="mt-1.5 block min-h-[48px] w-full rounded-xl border border-white/15 bg-[#080A10] px-4 font-mono text-lg font-semibold tracking-[0.2em] uppercase tabular-nums text-[#F8FAFC] placeholder:text-[#64748B] focus:border-[#3B82F6] focus:outline-none"
            />
            {validationError ? (
              <p className="mt-1.5 text-xs text-[#EF4444]">{validationError}</p>
            ) : null}
          </div>

          <button
            id="pass-lookup-submit-btn"
            data-testid="pass-lookup-submit-btn"
            type="submit"
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-4 py-2.5 text-sm font-semibold text-white transition-transform hover:bg-[#2563EB] active:scale-[0.98] cursor-pointer"
          >
            <span>Deschide Pass-ul</span>
            <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </form>
      </div>
    </div>
  );
}
