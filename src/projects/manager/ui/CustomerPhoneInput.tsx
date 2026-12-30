import { useId, useLayoutEffect, useRef } from 'react';
import { customerPhoneExample, customerPhoneValue } from '../domain/customerEdit';

export function CustomerPhoneInput({ label, value, onChange, required = false, disabled = false, fullWidth = false }: {
  label: string;
  fullWidth?: boolean;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const invalid = customerPhoneValue(value, required) === null;
    field.current?.setCustomValidity(invalid
      ? `Utilisez le format international, par exemple ${customerPhoneExample}.`
      : '');
  }, [value, required]);

  function addPrefix() {
    onChange('+226 ' + value.trimStart());
    field.current?.focus();
  }

  return (
    <div className={fullWidth ? 'jc-phone-field jc-form-span-full' : 'jc-phone-field'}>
      <label htmlFor={id}>{label}</label>
      <div className="jc-phone-input-row">
        <input
          id={id}
          ref={field}
          type="tel"
          required={required}
          disabled={disabled}
          placeholder={customerPhoneExample}
          value={value}
          onChange={e => onChange(e.target.value)}
        />
        {!/^(?:\+|00)/.test(value.replace(/\s/g, '')) && (
          <button type="button" className="jc-prefix-btn" disabled={disabled} onClick={addPrefix}
            aria-label="Ajouter l’indicatif +226">+226</button>
        )}
      </div>
    </div>
  );
}
