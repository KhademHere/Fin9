import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Renders an inline spinner and locks interactions while preserving button layout. */
  loading?: boolean;
  /** Uses solid red fill inside destructive confirmation dialogs. */
  solidDestructive?: boolean;
  children?: ReactNode;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'fs-btn-primary',
  secondary: 'fs-btn-secondary',
  ghost: 'fs-btn-ghost',
  destructive: 'fs-btn-destructive',
};

/**
 * Design system Button primitive backed by `.fs-btn` and its 4 semantic tiers.
 * Supports complete default, hover, active, focus-visible, disabled, and loading states.
 */
export function Button({
  variant = 'secondary',
  type = 'button',
  loading = false,
  solidDestructive = false,
  disabled = false,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const variantClass =
    variant === 'destructive' && solidDestructive
      ? 'fs-btn-destructive-solid'
      : VARIANT_CLASS[variant];

  const classes = ['fs-btn', variantClass, loading ? 'is-loading' : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="fs-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export default Button;
