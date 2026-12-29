import { useLayoutEffect, useRef } from 'react';
import { customerPhoneExample, customerPhoneValue } from '../domain/customerEdit';

export function CustomerPhoneInput({ value, onChange, required = false, disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const invalid = customerPhoneValue(value, required) === null;
    field.current?.setCustomValidity(invalid
      ? `Utilisez le format international, par exemple ${customerPhoneExample}.`
      : '');
  }, [value, required]);

  return (
    <input
      ref={field}
      type="tel"
      required={required}
      disabled={disabled}
      placeholder={customerPhoneExample}
      value={value}
      onChange={e => onChange(e.target.value)}
    />
  );
}
