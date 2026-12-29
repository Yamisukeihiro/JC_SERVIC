import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  AlertCircle,
  MoreHorizontal,
  Loader2,
} from 'lucide-react';

export type StatusTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info';

export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: StatusTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`jc-status-tag is-${tone}${className ? ' ' + className : ''}`}>
      {children}
    </span>
  );
}

export function FeedbackBanner({
  tone = 'info',
  message,
  onDismiss,
}: {
  tone?: 'success' | 'error' | 'info' | 'warning';
  message: string;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  const isAlert = tone === 'error';
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'error'
        ? AlertCircle
        : tone === 'warning'
          ? AlertTriangle
          : Info;

  return (
    <div
      role={isAlert ? 'alert' : 'status'}
      aria-live={isAlert ? 'assertive' : 'polite'}
      className={`jc-feedback-banner is-${tone}`}
    >
      <Icon size={16} aria-hidden="true" className="jc-feedback-icon" />
      <span className="jc-feedback-text">{message}</span>
      {onDismiss && (
        <button
          type="button"
          className="jc-feedback-dismiss"
          aria-label="Fermer le message"
          onClick={onDismiss}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function LoadingState({
  label = 'Chargement…',
  rows = 3,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <div className="jc-loading-block" role="status" aria-live="polite">
      <div className="jc-loading-caption">
        <Loader2 size={16} aria-hidden="true" className="jc-spin" />
        <span>{label}</span>
      </div>
      <div className="jc-skeleton-list" aria-hidden="true">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="jc-skeleton-row" />
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="jc-empty-state">
      <p className="jc-empty-title">{title}</p>
      {description && <p className="jc-empty-desc">{description}</p>}
      {action && <div className="jc-empty-action">{action}</div>}
    </div>
  );
}

export function DangerZone({
  title = 'Zone sensible',
  description,
  children,
}: {
  title?: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="jc-danger-zone" aria-label={title}>
      <div className="jc-danger-zone-head">
        <AlertTriangle size={16} aria-hidden="true" />
        <div>
          <h4>{title}</h4>
          <p>{description}</p>
        </div>
      </div>
      <div className="jc-danger-zone-actions">{children}</div>
    </section>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  headingId,
  headingTabIndex,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  headingId?: string;
  headingTabIndex?: number;
}) {
  return (
    <header className="jc-section-head">
      <div className="jc-section-head-copy">
        {eyebrow && <span className="jc-section-eyebrow">{eyebrow}</span>}
        <h2 id={headingId} tabIndex={headingTabIndex}>
          {title}
        </h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="jc-section-head-actions">{actions}</div>}
    </header>
  );
}

export function SummaryBox({
  title = 'Récapitulatif avant validation',
  items,
  note,
}: {
  title?: string;
  items: { label: string; value: string; strong?: boolean }[];
  note?: string;
}) {
  return (
    <div className="jc-summary-box" aria-label={title}>
      <p className="jc-summary-box-title">{title}</p>
      <dl className="jc-summary-grid">
        {items.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd className={item.strong ? 'is-strong' : ''}>{item.value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="jc-summary-note">{note}</p>}
    </div>
  );
}

export function ActionMenu({
  label = 'Plus d’actions',
  children,
}: {
  label?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOutside = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) {
        ref.current.open = false;
      }
    };
    document.addEventListener('click', closeOutside);
    return () => document.removeEventListener('click', closeOutside);
  }, []);

  return (
    <details ref={ref} className="jc-action-menu">
      <summary aria-label={label}>
        <MoreHorizontal size={16} aria-hidden="true" />
        <span>{label}</span>
      </summary>
      <div
        className="jc-action-menu-popover"
        onClick={() => {
          if (ref.current) ref.current.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

/**
 * Accessible slide-over side drawer rendered inline in the DOM tree
 * (preserving parent landmark containment for tests & screen readers,
 * while floating fixed over the viewport so list scroll position is never lost).
 */
export function ManagerDrawer({
  ariaLabel,
  title,
  subtitle,
  closeLabel = 'Fermer la fiche',
  onClose,
  headingRef,
  canCloseOnEscape = true,
  children,
}: {
  ariaLabel: string;
  title: string;
  subtitle?: string;
  closeLabel?: string;
  onClose: () => void;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  canCloseOnEscape?: boolean;
  children: React.ReactNode;
}) {
  const internalHeading = useRef<HTMLHeadingElement>(null);
  const effectiveHeading = headingRef ?? internalHeading;

  useEffect(() => {
    effectiveHeading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && canCloseOnEscape) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCloseOnEscape, onClose]);

  return (
    <div
      className="jc-drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="jc-drawer-panel" aria-label={ariaLabel}>
        <header className="jc-drawer-header">
          <div className="jc-drawer-title-group">
            <h3 ref={effectiveHeading} tabIndex={-1}>
              {title}
            </h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="jc-drawer-close"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
            <span>{closeLabel}</span>
          </button>
        </header>
        <div className="jc-drawer-body">{children}</div>
      </section>
    </div>
  );
}

export type ConfirmRequest = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmationWord?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void | Promise<void>;
};

export function ConfirmDialog({
  request,
  busy = false,
  onClose,
}: {
  request: ConfirmRequest | null;
  busy?: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [entry, setEntry] = React.useState('');
  const confirmed = !request?.confirmationWord || entry === request.confirmationWord;

  useEffect(() => {
    setEntry('');
    const el = dialogRef.current;
    if (!el) return;
    if (request && !el.open) {
      el.showModal();
    } else if (!request && el.open) {
      el.close();
    }
  }, [request]);

  const handleConfirm = async () => {
    if (!request || busy || !confirmed) return;
    const action = request.onConfirm;
    onClose();
    await action();
  };

  return (
    <dialog
      ref={dialogRef}
      className="jc-confirm-dialog"
      aria-labelledby="jc-confirm-title"
      aria-describedby="jc-confirm-desc"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      {request && (
        <div className="jc-confirm-card">
          <div className="jc-confirm-head">
            {request.tone === 'danger' ? (
              <AlertTriangle size={20} aria-hidden="true" className="jc-confirm-icon is-danger" />
            ) : (
              <Info size={20} aria-hidden="true" className="jc-confirm-icon is-primary" />
            )}
            <h3 id="jc-confirm-title">{request.title}</h3>
          </div>
          <p id="jc-confirm-desc" className="jc-confirm-desc">
            {request.message}
          </p>
          {request.confirmationWord && (
            <label className="jc-confirm-word">
              Tapez {request.confirmationWord} pour confirmer
              <input autoFocus type="text" autoComplete="off" disabled={busy} value={entry}
                onChange={e => setEntry(e.target.value)} />
            </label>
          )}
          <div className="jc-confirm-actions">
            <button type="button" disabled={busy} onClick={onClose}>
              {request.cancelLabel ?? 'Annuler'}
            </button>
            <button
              type="button"
              autoFocus={!request.confirmationWord}
              disabled={busy || !confirmed}
              className={request.tone === 'danger' ? 'jc-v2-danger-solid' : 'jc-v2-primary'}
              onClick={() => void handleConfirm()}
            >
              {request.confirmLabel ?? 'Confirmer'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
