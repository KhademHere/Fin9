import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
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
 */
export function Button({
  variant = 'secondary',
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const classes = ['fs-btn', VARIANT_CLASS[variant], className].filter(Boolean).join(' ');
  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}

export default Button;
