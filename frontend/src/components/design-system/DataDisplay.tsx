import React from 'react';
import { Bell, CheckCircle2, Sparkles, type LucideIcon } from 'lucide-react';
import { ThulasiCharacter } from '../brand/BrandAssets';
import { Button, Modal } from '../ui';

export interface AppIconProps {
  icon: LucideIcon;
  size?: number;
  className?: string;
}

export function AppIcon({ icon: Icon, size = 16, className = '' }: AppIconProps) {
  return <Icon size={size} strokeWidth={1.75} className={`shrink-0 ${className}`.trim()} aria-hidden="true" />;
}

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
}

export function IconButton({ icon: Icon, label, className = '', ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5EAE7] bg-white text-[#182B25] transition-colors hover:border-[#087F5B]/40 hover:bg-[#F4F7F5] disabled:cursor-not-allowed disabled:opacity-50 ${className}`.trim()}
      {...props}
    >
      <Icon size={16} strokeWidth={1.75} />
    </button>
  );
}

export interface AiAssistantCardProps {
  title?: string;
  subtitle?: string;
  badgeText?: string;
  children: React.ReactNode;
  className?: string;
}

export function AiAssistantCard({
  title = 'THULASI AI Assistant',
  subtitle = 'AI-suggested insights — pharmacist confirmation required',
  badgeText = 'AI Generated',
  children,
  className = '',
}: AiAssistantCardProps) {
  return (
    <div
      className={`rounded-xl border border-[#A78BFA]/45 bg-gradient-to-br from-[#F0EAFF]/70 via-white to-[#E6F4EF]/50 p-4 shadow-[0_4px_20px_rgba(115,87,232,0.10)] ${className}`.trim()}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ThulasiCharacter variant="avatar" />
          <div>
            <h3 className="text-sm font-semibold text-[#182B25]">{title}</h3>
            <p className="text-xs text-[#64748B]">{subtitle}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#A78BFA]/50 bg-[#F0EAFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#7357E8]">
          <Sparkles size={12} strokeWidth={2} />
          {badgeText}
        </span>
      </div>
      <div className="text-sm text-[#182B25]">{children}</div>
    </div>
  );
}

export interface NotificationItemProps {
  title: string;
  message: string;
  time: string;
  unread?: boolean;
  onClick?: () => void;
}

export function NotificationItem({ title, message, time, unread = false, onClick }: NotificationItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${
        unread
          ? 'border-[#087F5B]/30 bg-[#E6F4EF]/50 hover:bg-[#E6F4EF]/80'
          : 'border-[#E5EAE7] bg-white hover:bg-[#F4F7F5]'
      }`}
    >
      <span
        className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
          unread ? 'bg-[#087F5B] text-white' : 'bg-[#F4F7F5] text-[#64748B]'
        }`}
      >
        <Bell size={14} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-semibold text-[#182B25]">{title}</p>
          <span className="shrink-0 text-[11px] text-[#64748B]">{time}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-[#64748B]">{message}</p>
      </div>
    </button>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <p className="text-sm text-[#64748B]">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button
          variant={destructive ? 'danger' : 'primary'}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Tooltip({ content, children }: { content: string; children: React.ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#173B35] px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100"
      >
        {content}
      </span>
    </span>
  );
}

export function Tabs({
  tabs,
  activeId,
  onChange,
}: {
  tabs: { id: string; label: string }[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="inline-flex rounded-lg border border-[#E5EAE7] bg-[#F4F7F5] p-1">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              active ? 'bg-white text-[#087F5B] shadow-xs' : 'text-[#64748B] hover:text-[#182B25]'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function ProgressBar({ value, tone = 'emerald' }: { value: number; tone?: 'emerald' | 'purple' | 'blue' }) {
  const clamped = Math.max(0, Math.min(100, value));
  const barClass =
    tone === 'purple' ? 'bg-[#7357E8]' : tone === 'blue' ? 'bg-[#3985F7]' : 'bg-[#087F5B]';
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5EAE7]">
      <div className={`h-full rounded-full transition-all ${barClass}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-[#E5EAE7] ${className}`.trim()} />;
}

export function SuccessState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-[#16A36A]/30 bg-[#E6F4EF]/60 px-4 py-3 text-sm text-[#173B35]">
      <CheckCircle2 size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#16A36A]" />
      <div>
        <p className="font-semibold">{title}</p>
        {description && <p className="mt-0.5 text-xs text-[#64748B]">{description}</p>}
      </div>
    </div>
  );
}
