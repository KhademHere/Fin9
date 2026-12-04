import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Optional permanent label placed directly above the input field. */
  label?: string;
  /** Optional concise helper copy placed below the input field. */
  helperText?: string;
  /** Optional inline validation error displayed below the field. */
  error?: string | null;
  /** Optional leading icon rendered inside the left edge of the input well. */
  leadingIcon?: ReactNode;
  /** Optional trailing interactive element (e.g., clear button). */
  trailingAction?: ReactNode;
  /** Optional class applied to the `.fs-input-wrap` wrapper. */
  wrapperClassName?: string;
}

/**
 * Design system Input primitive backed by `.fs-input` and `.fs-input-wrap`.
 * Supports optional permanent labels, helper copy, and inline validation errors.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    helperText,
    error,
    leadingIcon,
    trailingAction,
    className = '',
    wrapperClassName = '',
    'aria-describedby': ariaDescribedBy,
    ...rest
  },
  ref
) {
  const autoId = useId();
  const inputId = id ?? (label ? autoId : undefined);
  const helperId = helperText ? `${autoId}-helper` : undefined;
  const errorId = error ? `${autoId}-error` : undefined;

  const describedBy = [ariaDescribedBy, helperId, errorId].filter(Boolean).join(' ') || undefined;

  const inputClasses = [
    'fs-input',
    leadingIcon ? 'has-leading-icon' : '',
    trailingAction ? 'has-trailing-action' : '',
    error ? 'is-error' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const control = (
    <div className={['fs-input-wrap', wrapperClassName].filter(Boolean).join(' ')}>
      {leadingIcon ? (
        <span className="fs-input-icon" aria-hidden="true">
          {leadingIcon}
        </span>
      ) : null}
      <input
        ref={ref}
        id={inputId}
        className={inputClasses}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {trailingAction ?? null}
    </div>
  );

  if (!label && !helperText && !error) {
    return control;
  }

  return (
    <div className="fs-input-field">
      {label ? (
        <label className="fs-field-label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      {control}
      {error ? (
        <p id={errorId} className="fs-input-error" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="fs-field-hint">
          {helperText}
        </p>
      ) : null}
    </div>
  );
});

export default Input;
