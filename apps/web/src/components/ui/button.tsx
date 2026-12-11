import { cn } from '@/lib/utils';
import type { ButtonHTMLAttributes } from 'react';

export function Button({ className, variant = 'outline', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'outline' | 'ghost' | 'solid' }) {
  return (
    <button
      className={cn(
        'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        variant === 'outline' && 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
        variant === 'ghost' && 'text-brand-600 hover:bg-brand-50',
        variant === 'solid' && 'bg-brand-600 text-white hover:bg-brand-500',
        className,
      )}
      {...p}
    />
  );
}
