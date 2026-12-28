import { Autocomplete as BaseAutocomplete } from '@base-ui/react/autocomplete'
import { useId } from 'react'

import { useLayer } from './layer'

export interface AutocompleteProps {
  label: string
  value: string
  /** Offered while typing; any other text is accepted too. */
  options: readonly string[]
  onChange: (value: string) => void
  placeholder?: string
  maxLength?: number
}

const LIMIT = 30

/** A free text input that suggests recorded values. */
export function Autocomplete({ label, value, options, onChange, placeholder, maxLength }: AutocompleteProps) {
  const id = useId()
  const layer = useLayer()
  return (
    <div className="analytik-field">
      <label className="analytik-field-label" htmlFor={id}>
        {label}
      </label>
      <BaseAutocomplete.Root items={options} value={value} onValueChange={onChange} limit={LIMIT}>
        <BaseAutocomplete.Input id={id} className="analytik-input" placeholder={placeholder} maxLength={maxLength} />
        <BaseAutocomplete.Portal container={layer.container} className={layer.className}>
          <BaseAutocomplete.Positioner className="analytik-positioner" sideOffset={6} align="start">
            <BaseAutocomplete.Popup className="analytik-popup analytik-menu analytik-combobox-popup analytik-suggestions">
              <BaseAutocomplete.List>
                {(option: string) => (
                  <BaseAutocomplete.Item key={option} value={option} className="analytik-menu-item">
                    {option}
                  </BaseAutocomplete.Item>
                )}
              </BaseAutocomplete.List>
            </BaseAutocomplete.Popup>
          </BaseAutocomplete.Positioner>
        </BaseAutocomplete.Portal>
      </BaseAutocomplete.Root>
    </div>
  )
}
