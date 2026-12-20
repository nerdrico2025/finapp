'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getActiveEntityId } from '@/lib/entity'
import { extractPdfText } from '@/lib/import/pdf-text'
import { detectNectonPdf } from '@/lib/import/profiles/necton'
import { parseNectonOptionsPdf, underlyingFor, type StatementOptions } from '@/lib/import/profiles/necton-options'
import { buildSeriesTrades, type BuildMove, type BuiltTrade } from '@/lib/options/statement-trades'
import { todayInBrazil } from '@/lib/options/calc'
import { upsertOptionExpiryEvents, deleteCalendarEvent } from '@/lib/google/calendar'
import type { TradeOperation } from '@/types'

type Supabase = Awaited<ReturnType<typeof createClient>>

// option_statement_moves e trade_operations.import_key não estão no Database
// tipado (src/types/index.ts é mantido à mão); mesmo atalho de investment_positions.
function table(supabase: Supabase, name: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (supabase as unknown as { from: (t: string) => any }).from(name)
}

function isMissingSchema(error: { code?: string; message?: string } | null): boolean {
  return !!error && (
    error.code === '42P01' || error.code === 'PGRST205' || error.code === '42703' || error.code === 'PGRST204'
    || /option_statement_moves|import_key/.test(error.message ?? '')
  )
}

const MIGRATION_HINT = 'Para importar as opções do extrato, rode a migração 20261220001_option_statement_moves.sql no Supabase.'

interface StoredMove {
  move_key: string
  seq: number
  trade_date: string
  kind: BuildMove['kind']
  option_type: 'call' | 'put' | null
  option_series: string
  expiration_date: string | null
  quantity: number
  premium: number | null
  fees: number
}

type ExistingTrade = TradeOperation & { import_key?: string | null }

const MANUAL_PREFIX = 'manual:'

/** move_key já guardados, em lotes (a lista vai na URL do PostgREST). */
async function knownMoveKeys(supabase: Supabase, userId: string, keys: string[]) {
  const known = new Set<string>()
  for (let i = 0; i < keys.length; i += 40) {
    const { data, error } = await table(supabase, 'option_statement_moves')
      .select('move_key').eq('user_id', userId).in('move_key', keys.slice(i, i + 40))
    if (error) return { known, error: error as { code?: string; message?: string } }
    for (const r of (data ?? []) as { move_key: string }[]) known.add(r.move_key)
  }
  return { known, error: null }
}

/** Operações de opções lidas do PDF da Necton. Null se não for esse extrato. */
export async function parseStatementOptionsAction(formData: FormData): Promise<StatementOptions | null> {
  const file = formData.get('file') as File | null
  if (!file) return null
  try {
    const text = await extractPdfText(Buffer.from(await file.arrayBuffer()))
    if (!detectNectonPdf(text)) return null
    const options = parseNectonOptionsPdf(text)
    return options.moves.length || options.positions.length ? options : null
  } catch {
    return null
  }
}

export interface OptionImportPreview {
  newMoves: number
  knownMoves: number
  series: number
  /** Cadastradas à mão que o extrato substitui. */
  manualToReplace: number
  tableMissing: boolean
}

/** Quantas linhas do extrato são novas e quantas operações manuais serão substituídas. */
export async function previewStatementOptions(options: StatementOptions): Promise<OptionImportPreview> {
  const empty = { newMoves: options.moves.length, knownMoves: 0, series: 0, manualToReplace: 0, tableMissing: false }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return empty
  const keys = options.moves.map(m => m.key)
  const seriesList = Array.from(new Set(options.moves.map(m => m.series)))

  let known = new Set<string>()
  const firstDate = new Map<string, string>()
  for (const m of options.moves) {
    if (!firstDate.has(m.series) || m.date < firstDate.get(m.series)!) firstDate.set(m.series, m.date)
  }
  if (keys.length) {
    const res = await knownMoveKeys(supabase, user.id, keys)
    if (res.error) return { ...empty, series: seriesList.length, tableMissing: isMissingSchema(res.error) }
    known = res.known
    const { data: stored } = await table(supabase, 'option_statement_moves')
      .select('option_series, trade_date, move_key').eq('user_id', user.id).in('option_series', seriesList)
    for (const r of (stored ?? []) as { option_series: string; trade_date: string; move_key: string }[]) {
      if (r.move_key.startsWith(MANUAL_PREFIX)) continue
      if (r.trade_date < (firstDate.get(r.option_series) ?? '9999')) firstDate.set(r.option_series, r.trade_date)
    }
  }

  let manualToReplace = 0
  if (seriesList.length) {
    const { data: manual, error } = await table(supabase, 'trade_operations')
      .select('option_series, entry_date')
      .eq('user_id', user.id).eq('type', 'options').is('import_key', null).in('option_series', seriesList)
    if (error && isMissingSchema(error)) return { ...empty, series: seriesList.length, tableMissing: true }
    for (const r of (manual ?? []) as { option_series: string; entry_date: string }[]) {
      if (r.entry_date >= (firstDate.get(r.option_series) ?? '9999')) manualToReplace++
    }
  }

  return {
    newMoves: keys.filter(k => !known.has(k)).length,
    knownMoves: keys.filter(k => known.has(k)).length,
    series: seriesList.length,
    manualToReplace,
    tableMissing: false,
  }
}

export interface OptionImportResult {
  error: string | null
  tableMissing: boolean
  newMoves: number
  series: number
  openTrades: number
  closedTrades: number
  replacedManual: number
  warnings: string[]
}

/**
 * Grava as linhas do extrato (uma vez cada) e remonta as operações das séries
 * envolvidas. Operações cadastradas à mão na mesma série, abertas a partir da
 * primeira linha do extrato, são substituídas; as abertas antes disso viram o
 * ponto de partida da série (o extrato encerra elas).
 */
export async function importStatementOptions(
  accountId: string | null,
  options: StatementOptions,
): Promise<OptionImportResult> {
  const result: OptionImportResult = {
    error: null, tableMissing: false, newMoves: 0, series: 0, openTrades: 0, closedTrades: 0, replacedManual: 0, warnings: [],
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ...result, error: 'Não autenticado' }
  const entityId = await getActiveEntityId(supabase, user.id)

  // 1) Linhas do extrato, cada uma uma única vez.
  const keys = options.moves.map(m => m.key)
  if (keys.length) {
    const { known, error: knownError } = await knownMoveKeys(supabase, user.id, keys)
    if (knownError) return isMissingSchema(knownError) ? { ...result, tableMissing: true, error: MIGRATION_HINT } : { ...result, error: knownError.message ?? 'Erro ao consultar o extrato.' }
    const fresh = options.moves
      .map((m, seq) => ({ m, seq }))
      .filter(({ m }) => !known.has(m.key))
      .map(({ m, seq }) => ({
        user_id: user.id,
        entity_id: entityId,
        account_id: accountId,
        move_key: m.key,
        seq,
        trade_date: m.date,
        kind: m.kind,
        option_type: m.optionType,
        option_series: m.series,
        expiration_date: m.expirationDate,
        quantity: m.quantity,
        premium: m.premium,
        fees: m.fees,
      }))
    if (fresh.length) {
      const { error } = await table(supabase, 'option_statement_moves')
        .upsert(fresh, { onConflict: 'user_id,move_key', ignoreDuplicates: true })
      if (error) return isMissingSchema(error) ? { ...result, tableMissing: true, error: MIGRATION_HINT } : { ...result, error: error.message }
    }
    result.newMoves = fresh.length
  }

  // 2) Séries a remontar: as do extrato (movimentos ou posição).
  const seriesSet = new Set([...options.moves.map(m => m.series), ...options.positions.map(p => p.series)])
  if (!seriesSet.size) return result
  const seriesList = Array.from(seriesSet)

  const { data: storedData, error: storedError } = await table(supabase, 'option_statement_moves')
    .select('move_key, seq, trade_date, kind, option_type, option_series, expiration_date, quantity, premium, fees')
    .eq('user_id', user.id).in('option_series', seriesList)
    .order('trade_date', { ascending: true }).order('seq', { ascending: true })
  if (storedError) return isMissingSchema(storedError) ? { ...result, tableMissing: true, error: MIGRATION_HINT } : { ...result, error: storedError.message }
  const stored = (storedData ?? []) as StoredMove[]

  let tradesQuery = supabase.from('trade_operations').select('*')
    .eq('user_id', user.id).eq('type', 'options').in('option_series', seriesList)
  if (entityId) tradesQuery = tradesQuery.eq('entity_id', entityId)
  const { data: existingData, error: existingError } = await tradesQuery
  if (existingError) return { ...result, error: existingError.message }
  const existing = (existingData ?? []) as ExistingTrade[]

  const positionBySeries = new Map(options.positions.map(p => [p.series, p]))
  const refStamp = options.referenceDate ? `${options.referenceDate}T12:00:00.000Z` : null
  const toInsert: Record<string, unknown>[] = []
  const toDelete: string[] = []
  const oldEvents = new Map<string, { google_event_id: string | null; google_reminder_event_id: string | null }>()

  for (const series of seriesList) {
    const moves = stored.filter(m => m.option_series === series)
    const statementMoves = moves.filter(m => !m.move_key.startsWith(MANUAL_PREFIX))
    if (!statementMoves.length) continue // só posição, sem nenhuma linha guardada: nada a montar
    const firstDate = statementMoves[0].trade_date
    const rows = existing.filter(t => t.option_series === series)

    // Cadastradas à mão: duplicadas (a partir do extrato) saem; abertas antes viram ponto de partida.
    const seeds: StoredMove[] = []
    for (const t of rows) {
      if (t.import_key) continue
      if (t.entry_date >= firstDate) {
        toDelete.push(t.id); result.replacedManual++
      } else if (t.option_status === 'open' || (!t.option_status && t.status === 'open')) {
        seeds.push({
          move_key: `${MANUAL_PREFIX}${t.id}`,
          seq: -1,
          trade_date: t.entry_date,
          kind: t.position === 'writer' ? 'sell' : 'buy',
          option_type: t.option_type,
          option_series: series,
          expiration_date: t.expiration_date,
          quantity: Number(t.quantity),
          premium: Number(t.premium ?? 0),
          fees: Number(t.fees ?? 0),
        })
        toDelete.push(t.id)
      }
    }
    if (seeds.length) {
      const { error } = await table(supabase, 'option_statement_moves').upsert(
        seeds.map(s => ({ ...s, user_id: user.id, entity_id: entityId, account_id: accountId })),
        { onConflict: 'user_id,move_key', ignoreDuplicates: true },
      )
      if (error) return { ...result, error: error.message }
    }
    for (const t of rows) if (t.import_key) toDelete.push(t.id)

    const all = [...seeds, ...moves].sort((a, b) => a.trade_date.localeCompare(b.trade_date) || a.seq - b.seq)
    const position = positionBySeries.get(series)
    const anyRow = rows.find(r => r.strike != null) ?? rows[0]
    const { trades, warnings } = buildSeriesTrades(
      {
        series,
        ticker: position?.underlying ? underlyingFor(series, position.underlying) : anyRow?.ticker ?? underlyingFor(series, null),
        optionType: position?.optionType ?? all.find(m => m.option_type)?.option_type ?? null,
        expirationDate: position?.expirationDate ?? all.find(m => m.expiration_date)?.expiration_date ?? null,
        strike: position?.strike ?? anyRow?.strike ?? null,
      },
      all.map(m => ({
        key: m.move_key,
        date: m.trade_date,
        kind: m.kind,
        optionType: m.option_type,
        expirationDate: m.expiration_date,
        premium: m.premium == null ? null : Number(m.premium),
        quantity: Number(m.quantity),
        fees: Number(m.fees),
      })),
    )
    result.warnings.push(...warnings)
    result.series++
    // Ficou posição aberta que o extrato não mostra no fim do período: falta um
    // extrato anterior (ex.: vendas de novembro de uma compra feita em outubro).
    const lastMove = statementMoves[statementMoves.length - 1].trade_date
    const fileHasSeries = options.moves.some(m => m.series === series)
    if (fileHasSeries && !position && options.referenceDate && options.referenceDate >= lastMove && trades.some(t => t.status === 'open')) {
      result.warnings.push(`${series}: o extrato tem movimentos sem a operação de abertura no app. Importe o extrato do mês anterior para fechar essa série.`)
    }

    // O que o usuário preencheu nas linhas antigas continua (notas, alvo, stop, preço no exercício...).
    const previous = new Map<string, ExistingTrade>()
    for (const t of rows) {
      const key = t.import_key ?? `${MANUAL_PREFIX}${t.id}`
      previous.set(key, t)
      if (t.google_event_id || t.google_reminder_event_id) oldEvents.set(key, { google_event_id: t.google_event_id, google_reminder_event_id: t.google_reminder_event_id })
    }
    for (const trade of trades) toInsert.push(rowFor(trade, previous, position?.marketPremium ?? null, refStamp, user.id, entityId))
  }

  // 3) Grava as novas e só então apaga as antigas (sem transação no PostgREST).
  if (toInsert.length) {
    const { error } = await supabase.from('trade_operations').insert(toInsert as never)
    if (error) return isMissingSchema(error) ? { ...result, tableMissing: true, error: MIGRATION_HINT } : { ...result, error: error.message }
  }
  const uniqueDelete = Array.from(new Set(toDelete))
  if (uniqueDelete.length) {
    const { error } = await supabase.from('trade_operations').delete().eq('user_id', user.id).in('id', uniqueDelete)
    if (error) return { ...result, error: `Operações novas gravadas, mas as antigas não foram apagadas: ${error.message}` }
  }
  result.openTrades = toInsert.filter(r => r.status === 'open').length
  result.closedTrades = toInsert.length - result.openTrades

  await syncExpiryEvents(supabase, user.id, toInsert, oldEvents)

  revalidatePath('/', 'layout')
  return result
}

function rowFor(
  trade: BuiltTrade,
  previous: Map<string, ExistingTrade>,
  marketPremium: number | null,
  refStamp: string | null,
  userId: string,
  entityId: string | null,
): Record<string, unknown> {
  const lotKey = trade.import_key.split('>')[0]
  const prev = previous.get(trade.import_key) ?? (trade.status === 'open' ? previous.get(lotKey) : undefined)
  const prevLot = previous.get(lotKey)
  const open = trade.status === 'open'

  let currentPremium: number | null = open ? prev?.current_premium ?? null : null
  let currentPremiumAt: string | null = open ? prev?.current_premium_updated_at ?? null : null
  if (open && marketPremium != null && refStamp && (!currentPremiumAt || currentPremiumAt <= refStamp)) {
    currentPremium = marketPremium
    currentPremiumAt = refStamp
  }

  return {
    user_id: userId,
    entity_id: entityId,
    type: 'options',
    ticker: trade.ticker,
    entry_date: trade.entry_date,
    exit_date: trade.exit_date,
    entry_price: 0,
    exit_price: trade.exit_price,
    quantity: trade.quantity,
    fees: trade.fees,
    status: trade.status,
    notes: prev?.notes ?? prevLot?.notes ?? null,
    stop_loss: open ? prev?.stop_loss ?? null : null,
    target_price: open ? prev?.target_price ?? null : null,
    option_series: trade.option_series,
    option_type: trade.option_type,
    expiration_date: trade.expiration_date,
    premium: trade.premium,
    option_status: trade.option_status,
    position: trade.position,
    strike: trade.strike,
    underlying_price_at_exercise: trade.option_status === 'exercised' ? prev?.underlying_price_at_exercise ?? null : null,
    current_premium: currentPremium,
    current_premium_updated_at: currentPremiumAt,
    google_event_id: open ? prev?.google_event_id ?? null : null,
    google_reminder_event_id: open ? prev?.google_reminder_event_id ?? null : null,
    import_key: trade.import_key,
  }
}

/** Lembretes de vencimento no Google Calendar: só para as abertas; os que sobraram são apagados. */
async function syncExpiryEvents(
  supabase: Supabase,
  userId: string,
  rows: Record<string, unknown>[],
  oldEvents: Map<string, { google_event_id: string | null; google_reminder_event_id: string | null }>,
) {
  try {
    const kept = new Set<string>()
    const today = todayInBrazil()
    for (const r of rows) {
      if (r.status !== 'open') continue
      const due = r.google_event_id as string | null
      const reminder = r.google_reminder_event_id as string | null
      if (due) kept.add(due)
      if (reminder) kept.add(reminder)
      const expiration = r.expiration_date as string | null
      if (!expiration || expiration < today || (due && reminder)) continue
      const ids = await upsertOptionExpiryEvents({
        userId,
        series: String(r.option_series ?? r.ticker),
        expirationDate: expiration,
        today,
        existingDueEventId: due,
        existingReminderEventId: reminder,
      })
      if (ids.dueEventId) kept.add(ids.dueEventId)
      if (ids.reminderEventId) kept.add(ids.reminderEventId)
      if (ids.dueEventId !== due || ids.reminderEventId !== reminder) {
        await table(supabase, 'trade_operations')
          .update({ google_event_id: ids.dueEventId, google_reminder_event_id: ids.reminderEventId })
          .eq('user_id', userId).eq('import_key', r.import_key as string)
      }
    }
    const stale = Array.from(oldEvents.values())
      .flatMap(e => [e.google_event_id, e.google_reminder_event_id])
      .filter((id): id is string => !!id && !kept.has(id))
    await Promise.all(stale.map(id => deleteCalendarEvent(userId, id)))
  } catch { /* Google Calendar é opcional */ }
}
