import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useApp } from '../../../context/AppContext';

export const Toast: React.FC = () => {
  const { toastMessage } = useApp();

  if (!toastMessage) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 max-w-[calc(100vw-24px)]"
    >
      <div className="flex items-center gap-2.5 px-5 py-3 rounded-full text-xs font-bold shadow-xl border border-[var(--jc-amber)]/40 bg-[var(--jc-forest-deep)] text-[#f3f2ec]">
        <CheckCircle2 className="w-4 h-4 text-[var(--jc-amber)] shrink-0" aria-hidden="true" />
        <span>{toastMessage}</span>
      </div>
    </div>
  );
};
