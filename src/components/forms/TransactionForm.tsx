'use client'

import { useState, useRef } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils/cn'
import { DateInput } from '@/components/ui/DateInput'
import { createTransaction, createTransfer, updateTransaction, type DuplicateMatch } from '@/lib/actions/transactions'
import { suggestCategory, learnRule, propagateCorrection } from '@/lib/actions/ai-categorization'
import { formatCurrency, formatDate } from '@/lib/utils/format'
import { CurrencyInput } from '@/components/ui/CurrencyInput'
import { CategorySelect } from '@/components/ui/CategorySelect'
import { UpgradePrompt } from '@/components/ui/UpgradePrompt'
import type { Account, Category, CategorySource } from '@/types'
import type { TransactionWithRelations } from '@/lib/actions/transactions'
import { accountOptions } from '@/lib/accounts/usage'
import { useActiveEntityId } from '@/contexts/EntityContext'
import { isInvestmentType, TRANSACTION_TYPE_LABEL } from '@/lib/transactions/kind'

const transactionSchema = z.object({
  type: z.enum(['income', 'expense', 'transfer', 'investment_out', 'investment_in']),
  amount: z.string().min(1, 'Informe o valor'),
  date: z.string().min(1, 'Informe a data'),
  account_id: z.string().min(1, 'Selecione uma conta'),
  category_id: z.string().optional(),
  description: z.string().optional(),
  notes: z.string().optional(),
  destination_account_id: z.string().optional(),
  transfer_amount: z.string().optional(),
})

type TransactionFormRaw = z.infer<typeof transactionSchema>

interface DuplicateInfo {
  matches: DuplicateMatch[]
}

interface TransactionFormProps {
  accounts: Account[]
  categories: Category[]
  defaultType?: 'income' | 'expense' | 'transfer' | 'investment_out' | 'investment_in'
  initialValues?: TransactionWithRelations
  transactionId?: string
  onSuccess: () => void
  onCancel: () => void
}

export function TransactionForm({
  accounts,
  categories,
  defaultType = 'expense',
  initialValues,
  transactionId,
  onSuccess,
  onCancel,
}: TransactionFormProps) {
  const isEditing = !!transactionId
  const [serverError, setServerError] = useState<string | null>(null)
  const [upgradePrompt, setUpgradePrompt] = useState<{ feature: string; message: string } | null>(null)
  const [duplicate, setDuplicate] = useState<DuplicateInfo | null>(null)
  const [pendingData, setPendingData] = useState<TransactionFormRaw | null>(null)
  const [aiSuggestion, setAiSuggestion] = useState<{
    source: 'rule' | 'ai' | 'keyword' | 'auto'
    category_name: string
    category_id: string
  } | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const today = new Date().toISOString().split('T')[0]

  // Na edição, a conta (e o destino) atuais entram nos selects mesmo inativos —
  // senão o select perde o valor e a transação seria salva em outra conta.
  const accountOpts = accountOptions(accounts, [initialValues?.account])
  const destinationOpts = accountOptions(accounts, [initialValues?.destination_account])

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<TransactionFormRaw>({
    resolver: zodResolver(transactionSchema),
    defaultValues: initialValues
      ? {
          type: initialValues.type,
          amount: String(initialValues.amount),
          date: initialValues.date,
          account_id: initialValues.account_id,
          category_id: initialValues.category_id ?? '',
          description: initialValues.description ?? '',
          notes: initialValues.notes ?? '',
          destination_account_id: initialValues.destination_account_id ?? '',
          transfer_amount: initialValues.transfer_amount ? String(initialValues.transfer_amount) : '',
        }
      : {
          type: defaultType,
          date: today,
          amount: '',
          account_id: accounts[0]?.id ?? '',
        },
  })

  const type = watch('type')
  const accountId = watch('account_id')
  const entityId = useActiveEntityId()
  /** Aplicação e Resgate só são oferecidos em conta de investimento (ou na edição de um lançamento desse tipo). */
  const showInvestmentTypes =
    accounts.find((a) => a.id === accountId)?.type === 'investment' || isInvestmentType(type)
  /** Transferência e investimento não têm categoria: não são receita nem despesa. */
  const hasCategory = type === 'income' || type === 'expense'
  const filteredCategories = categories.filter((c) =>
    !hasCategory ? false : c.type === (type === 'income' ? 'income' : 'expense')
  )

  async function triggerSuggest(desc: string) {
    if (!desc.trim() || !hasCategory) return
    setSuggesting(true)
    try {
      const s = await suggestCategory(desc, entityId, undefined, filteredCategories as Parameters<typeof suggestCategory>[3])
      if (s.category_id && (s.confidence === 'high' || s.confidence === 'medium')) {
        const current = watch('category_id')
        if (!current) {
          setValue('category_id', s.category_id)
          setAiSuggestion({ source: s.source, category_name: s.category_name, category_id: s.category_id })
        }
      }
    } catch {
      // suggestion failure is silent
    } finally {
      setSuggesting(false)
    }
  }

  const { onChange: rhfDescOnChange, onBlur: rhfDescOnBlur, ...descRegRest } = register('description')

  function handleDescChange(e: React.ChangeEvent<HTMLInputElement>) {
    rhfDescOnChange(e)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => triggerSuggest(e.target.value), 600)
  }

  function handleDescBlur(e: React.FocusEvent<HTMLInputElement>) {
    rhfDescOnBlur(e)
    if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null }
    if (e.target.value.trim()) triggerSuggest(e.target.value)
  }

  async function submitForm(data: TransactionFormRaw, force = false) {
    setServerError(null)

    const categoryId = data.type === 'income' || data.type === 'expense' ? (data.category_id || null) : null
    // Se a categoria salva é a mesma que a sugestão exibida, a fonte é a da
    // sugestão (regra/IA/palavra-chave/auto); qualquer outra coisa — escolha
    // do zero ou troca deliberada da sugestão — conta como 'manual'.
    const categorySource: CategorySource | null = categoryId
      ? (aiSuggestion && aiSuggestion.category_id === categoryId ? aiSuggestion.source : 'manual')
      : null

    const payload = {
      type: data.type,
      amount: parseFloat(data.amount) || 0,
      date: data.date,
      account_id: data.account_id,
      category_id: categoryId,
      category_source: categorySource,
      description: data.description || null,
      notes: data.notes || null,
      destination_account_id: data.destination_account_id || null,
      transfer_amount: data.transfer_amount ? parseFloat(data.transfer_amount) : null,
    }

    if (isEditing) {
      const result = await updateTransaction(transactionId!, payload)
      if (result.error) { setServerError(result.error); return }
      if (payload.description && payload.category_id) {
        learnRule(payload.description, payload.category_id, entityId).catch(() => {})
      }
      // Correção manual de uma categoria pré-existente → propaga pro
      // histórico. Fire-and-forget: não bloqueia o fechamento do form.
      if (
        payload.category_id &&
        payload.description &&
        categorySource === 'manual' &&
        initialValues &&
        initialValues.category_id !== payload.category_id
      ) {
        propagateCorrection(payload.description, payload.category_id, null, transactionId!)
          .then((res) => {
            if (res.updated > 0) {
              toast.success(
                `Categoria também atualizada em ${res.updated} transação${res.updated > 1 ? 'ões' : ''} antiga${res.updated > 1 ? 's' : ''} parecida${res.updated > 1 ? 's' : ''}.`
              )
            }
          })
          .catch(() => {})
      }
      onSuccess()
      return
    }

    if (data.type === 'transfer') {
      const result = await createTransfer(payload)
      if (result.error) { setServerError(result.error); return }
      onSuccess()
      return
    }

    const result = await createTransaction({ ...payload, force })

    if (result.error === 'LIMIT_REACHED') {
      setUpgradePrompt({ feature: result.feature!, message: result.message! })
      return
    }

    if (result.duplicate) {
      setPendingData(data)
      setDuplicate({ matches: result.duplicateMatches ?? [] })
      return
    }

    if (result.error) {
      setServerError(result.error)
      return
    }

    if (payload.description && payload.category_id) {
      learnRule(payload.description, payload.category_id, entityId).catch(() => {})
    }
    onSuccess()
  }

  async function handleFormSubmit(data: TransactionFormRaw) {
    await submitForm(data, false)
  }

  async function handleForceCreate() {
    if (!pendingData) return
    setDuplicate(null)
    await submitForm(pendingData, true)
  }

  return (
    <>
      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4">
        {upgradePrompt && (
          <UpgradePrompt
            feature={upgradePrompt.feature as 'transactions'}
            message={upgradePrompt.message}
            onClose={() => setUpgradePrompt(null)}
          />
        )}

        {serverError && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            <p className="text-sm text-red-700">{serverError}</p>
          </div>
        )}

        {/* Type toggle */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1.5">Tipo</label>
          <div className="flex gap-1.5 p-1 bg-gray-100 rounded-lg">
            {([
              'expense', 'income', 'transfer',
              ...(showInvestmentTypes ? (['investment_out', 'investment_in'] as const) : []),
            ] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setValue('type', t)}
                title={t === 'investment_out'
                  ? 'Dinheiro que sai do caixa para um ativo (compra de ação, opção, aplicação em renda fixa). Não é despesa.'
                  : t === 'investment_in'
                    ? 'Dinheiro que volta de um ativo para o caixa (venda, resgate). Não é receita.'
                    : undefined}
                className={cn(
                  'flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-colors',
                  type === t
                    ? t === 'expense'
                      ? 'bg-white text-red-700 shadow-sm'
                      : t === 'income'
                        ? 'bg-white text-emerald-700 shadow-sm'
                        : isInvestmentType(t)
                          ? 'bg-white text-violet-700 shadow-sm'
                          : 'bg-white text-blue-700 shadow-sm'
                    : 'text-gray-500 hover:text-gray-700'
                )}
              >
                {t === 'expense' ? '↓ Despesa' : t === 'income' ? '↑ Receita' : t === 'transfer' ? '⇄ Transferência' : t === 'investment_out' ? `→ ${TRANSACTION_TYPE_LABEL[t]}` : `← ${TRANSACTION_TYPE_LABEL[t]}`}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {/* Amount */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Valor</label>
            <Controller
              name="amount"
              control={control}
              render={({ field }) => (
                <CurrencyInput
                  value={field.value}
                  onChange={field.onChange}
                  onBlur={field.onBlur}
                />
              )}
            />
            {errors.amount && <p className="mt-1 text-xs text-red-600">{errors.amount.message}</p>}
          </div>

          {/* Date */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Data</label>
            <Controller
          name="date"
          control={control}
          render={({ field }) => (
            <DateInput value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} />
          )}
        />
            {errors.date && <p className="mt-1 text-xs text-red-600">{errors.date.message}</p>}
          </div>
        </div>

        {/* Account */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1.5">
            {type === 'transfer' ? 'Conta de origem' : 'Conta'}
          </label>
          <select
            {...register('account_id')}
            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
          >
            <option value="">Selecione uma conta</option>
            {accountOpts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}{acc.inactive ? ' (oculta)' : ''}
              </option>
            ))}
          </select>
          {errors.account_id && <p className="mt-1 text-xs text-red-600">{errors.account_id.message}</p>}
        </div>

        {/* Destination account (transfer only) */}
        {type === 'transfer' && (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Conta de destino</label>
              <select
                {...register('destination_account_id')}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              >
                <option value="">Selecione</option>
                {destinationOpts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}{acc.inactive ? ' (oculta)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Valor recebido</label>
              <Controller
                name="transfer_amount"
                control={control}
                render={({ field }) => (
                  <CurrencyInput
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    placeholder="Mesmo valor"
                  />
                )}
              />
            </div>
          </div>
        )}

        {/* Description — placed before category so blur can pre-fill it */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1.5">Descrição</label>
          <input
            type="text"
            placeholder="Ex: Almoço no restaurante..."
            {...descRegRest}
            onChange={handleDescChange}
            onBlur={handleDescBlur}
            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
          />
        </div>

        {isInvestmentType(type) && (
          <p className="text-xs text-violet-700 bg-violet-50 rounded-lg px-3 py-2">
            {type === 'investment_out'
              ? 'Aplicação: o dinheiro sai do caixa da conta e vira ativo. Muda o saldo da conta, mas não entra como despesa.'
              : 'Resgate: o dinheiro volta do ativo para o caixa da conta. Muda o saldo da conta, mas não entra como receita.'}
            {' '}O lucro ou prejuízo fica em Investimentos → Operações.
          </p>
        )}

        {/* Category (only income/expense) */}
        {hasCategory && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-medium text-gray-700">Categoria</label>
              {suggesting && <Loader2 className="w-3 h-3 animate-spin text-gray-400" />}
              {!suggesting && aiSuggestion && (
                <span className={cn(
                  'text-xs px-2 py-0.5 rounded-full font-medium',
                  aiSuggestion.source === 'auto'
                    ? 'bg-emerald-50 text-emerald-600'
                    : aiSuggestion.source === 'rule'
                      ? 'bg-blue-50 text-blue-600'
                      : aiSuggestion.source === 'keyword'
                        ? 'bg-amber-50 text-amber-600'
                        : 'bg-purple-50 text-purple-600'
                )}>
                  {aiSuggestion.source === 'auto'
                    ? '✓ Auto'
                    : aiSuggestion.source === 'rule'
                      ? '✓ Regra'
                      : aiSuggestion.source === 'keyword'
                        ? '🔍 Sugestão'
                        : '✨ IA'}
                </span>
              )}
            </div>
            <Controller
              name="category_id"
              control={control}
              render={({ field }) => (
                <CategorySelect
                  categories={filteredCategories}
                  value={field.value ?? ''}
                  onChange={(val) => {
                    field.onChange(val)
                    if (aiSuggestion && val !== aiSuggestion.category_id) setAiSuggestion(null)
                  }}
                />
              )}
            />
          </div>
        )}

        {/* Notes */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1.5">
            Observações <span className="text-gray-400 font-normal">(opcional)</span>
          </label>
          <textarea
            rows={2}
            placeholder="Notas adicionais..."
            {...register('notes')}
            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
          />
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className={cn(
              'flex-1 flex justify-center items-center gap-2 py-2.5 px-4 text-white text-sm font-medium rounded-lg transition-colors',
              type === 'expense'
                ? 'bg-red-600 hover:bg-red-700 disabled:bg-red-400'
                : type === 'income'
                  ? 'bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400'
                  : isInvestmentType(type)
                    ? 'bg-violet-600 hover:bg-violet-700 disabled:bg-violet-400'
                    : 'bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400'
            )}
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : isEditing ? 'Salvar alterações' : 'Salvar'}
          </button>
        </div>
      </form>

      {/* Duplicate confirmation modal */}
      {duplicate && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-10 h-10 bg-amber-100 rounded-full flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-900">
                  {duplicate.matches.length > 1
                    ? 'Possíveis duplicatas detectadas'
                    : 'Possível duplicata detectada'}
                </h3>
                <p className="text-sm text-gray-500 mt-1">
                  Esta transação se parece com {duplicate.matches.length > 1 ? 'estas que já estão' : 'esta que já está'} registrada{duplicate.matches.length > 1 ? 's' : ''}. Confira antes de registrar:
                </p>
              </div>
            </div>

            <div className="space-y-2 mb-5 max-h-60 overflow-y-auto">
              {duplicate.matches.map((m) => (
                <div key={m.id} className="border border-gray-100 rounded-xl p-3 bg-gray-50/60">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-gray-800 truncate">
                      {m.description || 'Sem descrição'}
                    </span>
                    <span className="text-sm font-semibold text-gray-900 shrink-0">
                      {formatCurrency(m.amount)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-500">
                    <span>{formatDate(m.date)}</span>
                    {m.categoryName && <span>· {m.categoryName}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {m.reasons.map((r, i) => (
                      <span key={i} className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">
                        {r}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => { setDuplicate(null); setPendingData(null) }}
                className="flex-1 py-2.5 px-4 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition-colors"
              >
                Não registrar
              </button>
              <button
                onClick={handleForceCreate}
                className="flex-1 py-2.5 px-4 bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium rounded-lg transition-colors"
              >
                Registrar mesmo assim
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
