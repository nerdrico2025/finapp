'use client'

import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { brToIso, isoToBr, maskBr } from '@/lib/utils/date-br'

export { brToIso, isoToBr, maskBr }

/**
 * Campo de data sempre em DD/MM/AAAA, qualquer que seja o idioma do
 * navegador. O <input type="date"> nativo segue o idioma do sistema
 * (MM/DD/YYYY num macOS em inglês), por isso o texto é digitado aqui com
 * máscara e o calendário nativo fica só como botão.
 *
 * `value` e `onChange` usam ISO (AAAA-MM-DD) — o mesmo formato do banco e do
 * <input type="date">, então troca 1-para-1. Data incompleta ou inválida
 * emite ''.
 */

interface DateInputProps {
  value?: string | null
  onChange?: (iso: string) => void
  onBlur?: () => void
  name?: string
  id?: string
  min?: string
  max?: string
  disabled?: boolean
  placeholder?: string
  className?: string
  /** Tamanho compacto (filtros). */
  size?: 'md' | 'sm'
  'aria-label'?: string
}

export function DateInput({
  value, onChange, onBlur, name, id, min, max, disabled,
  placeholder = 'DD/MM/AAAA', className, size = 'md', ...rest
}: DateInputProps) {
  const [text, setText] = useState(() => isoToBr(value))
  const lastEmitted = useRef<string>(value ?? '')
  const pickerRef = useRef<HTMLInputElement>(null)

  // Valor trocado de fora (pré-preenchimento, reset do formulário).
  useEffect(() => {
    const v = value ?? ''
    if (v !== lastEmitted.current) {
      lastEmitted.current = v
      setText(isoToBr(v))
    }
  }, [value])

  function emit(iso: string) {
    if (iso === lastEmitted.current) return
    lastEmitted.current = iso
    onChange?.(iso)
  }

  function handleText(e: React.ChangeEvent<HTMLInputElement>) {
    const masked = maskBr(e.target.value)
    setText(masked)
    emit(masked.length === 10 ? brToIso(masked) : '')
  }

  function handlePicker(e: React.ChangeEvent<HTMLInputElement>) {
    const iso = e.target.value
    setText(isoToBr(iso))
    emit(iso)
  }

  function openPicker() {
    const el = pickerRef.current
    if (!el) return
    try {
      el.showPicker()
    } catch {
      el.focus()
      el.click()
    }
  }

  const invalid = text.length === 10 && !brToIso(text)
  const sm = size === 'sm'

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        id={id}
        name={name}
        value={text}
        onChange={handleText}
        onBlur={onBlur}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={10}
        aria-invalid={invalid || undefined}
        aria-label={rest['aria-label']}
        className={cn(
          'w-full border rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent tabular-nums',
          sm ? 'text-xs px-2 py-1.5 pr-7' : 'text-sm px-3 py-2.5 pr-10',
          invalid ? 'border-red-400' : 'border-gray-300',
          className,
        )}
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={openPicker}
        disabled={disabled}
        aria-label="Abrir calendário"
        className={cn(
          'absolute top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 disabled:opacity-50',
          sm ? 'right-1.5' : 'right-2.5',
        )}
      >
        <CalendarDays className={sm ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      </button>
      {/* Calendário nativo escondido: só para escolher no clique. */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden
        value={brToIso(text)}
        min={min}
        max={max}
        onChange={handlePicker}
        className="absolute right-0 bottom-0 w-0 h-0 opacity-0 pointer-events-none"
      />
    </div>
  )
}
