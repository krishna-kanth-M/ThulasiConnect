import React from 'react';
import { Search } from 'lucide-react';

export const dsInputBase =
  'h-9 w-full rounded-lg border border-[#E5EAE7] bg-white px-3 text-sm text-[#182B25] placeholder-[#64748B] transition-colors focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 disabled:cursor-not-allowed disabled:bg-[#F4F7F5] disabled:text-[#64748B]';

export interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export function TextInput({ label, helperText, error, className = '', id, ...props }: TextInputProps) {
  const inputId = id || (label ? `tc-input-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-semibold text-[#182B25]">
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`${dsInputBase} ${error ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15' : ''} ${className}`.trim()}
        {...props}
      />
      {error ? (
        <p className="text-xs font-medium text-[#DC2626]">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-[#64748B]">{helperText}</p>
      ) : null}
    </div>
  );
}

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
}

export function SearchInput({ label, className = '', ...props }: SearchInputProps) {
  return (
    <div className="space-y-1">
      {label && <label className="block text-xs font-semibold text-[#182B25]">{label}</label>}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" strokeWidth={1.75} />
        <input type="search" className={`${dsInputBase} pl-9 ${className}`.trim()} {...props} />
      </div>
    </div>
  );
}

export interface SelectInputProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export function SelectInput({ label, helperText, error, className = '', id, children, ...props }: SelectInputProps) {
  const selectId = id || (label ? `tc-select-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={selectId} className="block text-xs font-semibold text-[#182B25]">
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={`${dsInputBase} ${error ? 'border-[#DC2626]' : ''} ${className}`.trim()}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p className="text-xs font-medium text-[#DC2626]">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-[#64748B]">{helperText}</p>
      ) : null}
    </div>
  );
}

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
}

export function Checkbox({ label, className = '', ...props }: CheckboxProps) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 text-sm text-[#182B25] ${className}`.trim()}>
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-[#E5EAE7] text-[#087F5B] focus:ring-[#087F5B]/30"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}

export interface RadioProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
}

export function Radio({ label, className = '', ...props }: RadioProps) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 text-sm text-[#182B25] ${className}`.trim()}>
      <input
        type="radio"
        className="h-4 w-4 border-[#E5EAE7] text-[#087F5B] focus:ring-[#087F5B]/30"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, disabled = false }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-[#087F5B]' : 'bg-[#CBD5E1]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 translate-y-0.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
      {label && <span className="text-sm text-[#182B25]">{label}</span>}
    </button>
  );
}
