import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { clsx } from 'clsx';

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'ai';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const variants = {
    primary: 'bg-[#1D4ED8] text-white shadow-sm hover:bg-blue-800 active:bg-[#173B67]',
    secondary: 'border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100',
    outline: 'border border-[#E2E8F0] bg-white text-[#172B4D] hover:border-[#3B82F6]/40 hover:bg-[#F4F7FB]',
    danger: 'bg-[#DC2626] text-white shadow-sm hover:bg-red-700',
    ghost: 'text-[#172B4D] hover:bg-[#E2E8F0]/50',
    ai: 'border border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-2.5 text-sm',
  };
  return <button className={clsx(base, variants[variant], sizes[size], className)} {...props} />;
}

export function Card({
  children,
  className,
  tone = 'default',
}: {
  children: React.ReactNode;
  className?: string;
  tone?: 'default' | 'coral' | 'amber' | 'lavender' | 'mint' | 'blue';
}) {
  const toneClasses = {
    default: 'border-[#E5EAE7] bg-white',
    coral: 'border-[#F0789B]/35 bg-gradient-to-br from-[#FFE3EB]/75 via-[#FCE7F3]/55 to-white',
    amber: 'border-[#F4B740]/45 bg-gradient-to-br from-[#FFF0C2]/75 via-[#FFF0DB]/55 to-white',
    lavender: 'border-[#A78BFA]/40 bg-gradient-to-br from-[#F0EAFF]/80 via-[#E8F2FF]/45 to-white',
    mint: 'border-[#20C997]/35 bg-gradient-to-br from-[#D9F8EB]/75 via-[#E6F4EF]/50 to-white',
    blue: 'border-[#7CC4FA]/45 bg-gradient-to-br from-[#E8F2FF]/80 via-[#F0EAFF]/35 to-white',
  }[tone];
  return (
    <div className={clsx('rounded-2xl border shadow-[0_2px_10px_rgba(24,43,37,0.05)]', toneClasses, className)}>
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'blue' | 'navy' | 'teal' | 'green' | 'amber' | 'red' | 'purple';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-slate-100 text-slate-700 border border-slate-200',
    blue: 'border border-blue-200 bg-blue-50 text-blue-800',
    navy: 'bg-[#173B67] text-white',
    teal: 'border border-teal-200 bg-teal-50 text-teal-800',
    green: 'border border-green-200 bg-green-50 text-green-800',
    amber: 'border border-amber-200 bg-amber-50 text-amber-800',
    red: 'border border-red-200 bg-red-50 text-red-800',
    purple: 'border border-violet-200 bg-violet-50 text-violet-800',
  };
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'accent' | 'warning' | 'danger' | 'success' | 'purple';
}) {
  const toneStyles = {
    default: {
      card: 'border-[#087F5B]/30 bg-gradient-to-br from-[#087F5B] via-[#16A36A] to-[#20C997] text-white',
      label: 'text-white/85',
      value: 'text-white',
      sublabel: 'text-white/85',
      icon: 'bg-white/20 text-white ring-1 ring-white/30',
    },
    accent: {
      card: 'border-[#2563EB]/30 bg-gradient-to-br from-[#2563EB] via-[#3985F7] to-[#60A5FA] text-white',
      label: 'text-white/90',
      value: 'text-white',
      sublabel: 'text-white/85',
      icon: 'bg-white/20 text-white ring-1 ring-white/30',
    },
    warning: {
      card: 'border-[#F59E0B]/40 bg-gradient-to-br from-[#FFF0C2] via-[#FDE68A] to-[#FBBF24] text-[#451A03]',
      label: 'text-[#78350F]',
      value: 'text-[#451A03]',
      sublabel: 'text-[#78350F]',
      icon: 'bg-[#F59E0B]/20 text-[#92400E] ring-1 ring-[#D97706]/30',
    },
    danger: {
      card: 'border-[#EC4899]/30 bg-gradient-to-br from-[#EC4899] via-[#F0789B] to-[#FB7185] text-white',
      label: 'text-white/90',
      value: 'text-white',
      sublabel: 'text-white/85',
      icon: 'bg-white/20 text-white ring-1 ring-white/30',
    },
    success: {
      card: 'border-[#087F5B]/30 bg-gradient-to-br from-[#087F5B] via-[#16A36A] to-[#20C997] text-white',
      label: 'text-white/90',
      value: 'text-white',
      sublabel: 'text-white/85',
      icon: 'bg-white/20 text-white ring-1 ring-white/30',
    },
    purple: {
      card: 'border-[#7357E8]/30 bg-gradient-to-br from-[#7357E8] via-[#8B5CF6] to-[#A78BFA] text-white',
      label: 'text-white/90',
      value: 'text-white',
      sublabel: 'text-white/85',
      icon: 'bg-white/20 text-white ring-1 ring-white/30',
    },
  }[tone];
  return (
    <div className={clsx('tc-card-interactive relative overflow-hidden rounded-2xl border p-4 shadow-[0_8px_24px_rgba(24,43,37,0.10)]', toneStyles.card)}>
      <span className="pointer-events-none absolute -right-5 -top-5 h-20 w-20 rounded-full bg-white/15 blur-xs" aria-hidden="true" />
      <span className="pointer-events-none absolute -bottom-6 -left-4 h-16 w-16 rounded-full bg-white/10" aria-hidden="true" />
      <div className="relative flex items-start justify-between gap-2">
        <span className={clsx('text-[11px] font-semibold uppercase tracking-wider', toneStyles.label)}>{label}</span>
        {icon && <div className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl shadow-xs', toneStyles.icon)}>{icon}</div>}
      </div>
      <div className={clsx('relative mt-2 text-2xl font-bold tabular-nums tracking-tight', toneStyles.value)}>{value}</div>
      {sublabel && <div className={clsx('relative mt-1 text-xs font-medium', toneStyles.sublabel)}>{sublabel}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#173B67] sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingState({ message = 'Loading operational data...' }: { message?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white p-10 text-sm text-slate-600">
      <Loader2 className="h-5 w-5 animate-spin text-[#1D4ED8]" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-white px-6 py-12 text-center">
      <h3 className="text-sm font-semibold text-[#172B4D]">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-slate-600">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#173B67]/40 backdrop-blur-xs p-4">
      <div className={clsx('w-full rounded-xl border border-[#E2E8F0] bg-white shadow-xl', maxWidth)}>
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <h2 className="text-base font-semibold text-[#173B67]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[#64748B] hover:bg-[#F4F7FB] hover:text-[#172B4D] cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[80vh] overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

interface ToastItem {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

const ToastContext = createContext<{ notify: (message: string, tone?: 'success' | 'error' | 'info') => void } | null>(
  null,
);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="fixed right-4 bottom-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'flex items-center gap-2 rounded-xl border px-4 py-3 text-sm shadow-lg',
              t.tone === 'success' && 'border-green-200 bg-green-50 text-green-800',
              t.tone === 'error' && 'border-red-200 bg-red-50 text-red-800',
              t.tone === 'info' && 'border-blue-200 bg-blue-50 text-blue-800',
            )}
          >
            {t.tone === 'success' && <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />}
            {t.tone === 'error' && <AlertCircle className="h-4 w-4 text-[#DC2626]" />}
            {t.tone === 'info' && <Info className="h-4 w-4 text-[#1D4ED8]" />}
            <span>{t.message}</span>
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

export const inputClass =
  'w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 transition-colors focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 disabled:cursor-not-allowed disabled:bg-[#F4F7FB] disabled:text-slate-500';
