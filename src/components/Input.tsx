import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Optional leading icon rendered inside the left edge of the input well. */
  leadingIcon?: ReactNode;
  /** Optional trailing interactive element (e.g., clear button). */
  trailingAction?: ReactNode;
  /** Optional class applied to the `.fs-input-wrap` wrapper. */
  wrapperClassName?: string;
}

/**
 * Design system Input primitive backed by `.fs-input` and `.fs-input-wrap`.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { leadingIcon, trailingAction, className = '', wrapperClassName = '', ...rest },
  ref
) {
  const inputClasses = [
    'fs-input',
    leadingIcon ? 'has-leading-icon' : '',
    trailingAction ? 'has-trailing-action' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={['fs-input-wrap', wrapperClassName].filter(Boolean).join(' ')}>
      {leadingIcon ? (
        <span className="fs-input-icon" aria-hidden="true">
          {leadingIcon}
        </span>
      ) : null}
      <input ref={ref} className={inputClasses} {...rest} />
      {trailingAction ?? null}
    </div>
  );
});

export default Input;
