import { v4 as uuid } from 'uuid'
import { supabase } from '@/services/supabase/client'
import {
  saveTurnoEspecialLocal,
  removeTurnoEspecialLocal,
  getTurnoEspecialPorPeriodo,
  getTurnoEspecialIdLocal,
  upsertTurnoEspecialLocal,
  enqueuePendingSync,
} from '@/services/supabase/localDb'
import type { TipoTurno } from '@/types'

// ─── Marcar um dia como turno especial (ou trocar o tipo de um já marcado) ────

export async function marcarTurnoEspecial(userId: string, data: string, tipo: TipoTurno): Promise<void> {
  // Reaproveita o id local se o dia já estava marcado (ex.: trocando de
  // 'livre' pra 'auditorio') — senão gera um novo.
  const idExistente = await getTurnoEspecialIdLocal(data)
  const id = idExistente ?? uuid()
  await saveTurnoEspecialLocal(data, id, tipo)

  const enfileirarRetry = () =>
    enqueuePendingSync({
      id: uuid(),
      tipo: 'insert',
      tabela: 'special_shift_days',
      payload: { id, user_id: userId, data, tipo },
    })

  if (navigator.onLine) {
    try {
      // upsert: pode ser a primeira marcação do dia OU uma troca de tipo
      // num dia já marcado — (user_id, data) é a chave única da tabela.
      const { error } = await supabase
        .from('special_shift_days')
        .upsert({ id, user_id: userId, data, tipo }, { onConflict: 'user_id,data' })
      if (error) throw error
    } catch {
      await enfileirarRetry()
    }
  } else {
    await enfileirarRetry()
  }
}

// ─── Desmarcar turno especial de um dia ───────────────────────────────────────

export async function desmarcarTurnoEspecial(userId: string, data: string): Promise<void> {
  // Guarda o id local antes de apagar — a fila de retry (processSyncQueue)
  // deleta por id, não por (user_id, data).
  const idLocal = await getTurnoEspecialIdLocal(data)
  await removeTurnoEspecialLocal(data)

  const enfileirarRetry = () =>
    enqueuePendingSync({
      id: uuid(),
      tipo: 'delete',
      tabela: 'special_shift_days',
      payload: { id: idLocal, user_id: userId, data },
    })

  if (navigator.onLine) {
    try {
      const { error } = await supabase
        .from('special_shift_days')
        .delete()
        .eq('user_id', userId)
        .eq('data', data)
      if (error) throw error
    } catch {
      await enfileirarRetry()
    }
  } else {
    await enfileirarRetry()
  }
}

// ─── Buscar dias de turno especial do período ─────────────────────────────────

export async function getTurnoEspecialPeriodo(
  userId: string,
  inicio: string,
  fim: string
): Promise<Map<string, TipoTurno>> {
  if (navigator.onLine) {
    try {
      const { data, error } = await supabase
        .from('special_shift_days')
        .select('id, data, tipo')
        .eq('user_id', userId)
        .gte('data', inicio)
        .lte('data', fim)

      if (!error && data) {
        const linhas = data as { id: string; data: string; tipo: TipoTurno }[]
        await upsertTurnoEspecialLocal(linhas)
        return new Map(linhas.map((d) => [d.data, d.tipo]))
      }
    } catch {
      // cai pro cache local
    }
  }

  const locais = await getTurnoEspecialPorPeriodo(inicio, fim)
  return new Map(locais.map((d) => [d.data, d.tipo]))
}
