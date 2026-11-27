import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, X } from 'lucide-react';

interface ToastItem {
  id: string;
  type: 'success' | 'warning' | 'error';
  message: string;
}

interface ToastContextValue {
  pushToast: (type: ToastItem['type'], message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg text-sm backdrop-blur-md transition-all ${
              t.type === 'success'
                ? 'bg-emerald-50/95 dark:bg-[#19152E]/95 border-emerald-500/40 text-emerald-900 dark:text-emerald-200'
                : t.type === 'warning'
                ? 'bg-amber-50/95 dark:bg-[#19152E]/95 border-amber-500/40 text-amber-900 dark:text-amber-200'
                : 'bg-rose-50/95 dark:bg-[#19152E]/95 border-rose-500/40 text-rose-900 dark:text-rose-200'
            }`}
          >
            {t.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />}
            {t.type === 'warning' && <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />}
            {t.type === 'error' && <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              onClick={() => dismiss(t.id)}
              className="p-0.5 opacity-60 hover:opacity-100"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
