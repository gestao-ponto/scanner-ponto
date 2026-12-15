import { useState, useMemo } from 'react'
import { format, eachDayOfInterval, getDay, isWeekend } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { X, Clock } from 'lucide-react'
import { useRecords } from '@/features/work-records/useRecords'
import { atribuirTipos } from '@/features/work-records/calculations'
import type { DailySummary, TipoTurno } from '@/types'
import { formatDataLonga, minutosParaLabel } from '@/utils/dateUtils'

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export function Calendario() {
  const { summaries, periodo, diasEspeciais, marcarTurnoEspecial, desmarcarTurnoEspecial } = useRecords()
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null)
  const [alterandoTurno, setAlterandoTurno] = useState(false)

  const summaryMap = useMemo(() => {
    const map = new Map<string, DailySummary>()
    summaries.forEach((s) => map.set(s.data, s))
    return map
  }, [summaries])

  const dias = useMemo(() =>
    eachDayOfInterval({ start: periodo.inicio, end: periodo.fim }),
    [periodo]
  )

  const primeiroOffset = getDay(periodo.inicio)

  function statusDia(isoData: string, dia: Date) {
    if (isWeekend(dia)) return 'fds'
    const s = summaryMap.get(isoData)
    if (!s) return 'ausente'
    if (s.hora_extra > 0 || s.banco_horas > 0) return 'extra'
    return s.status
  }

  const corStatus: Record<string, { bg: string; text: string; border: string }> = {
    fds:       { bg: 'var(--cal-fds)',              text: 'var(--cal-fds-text)',          border: 'transparent' },
    ausente:   { bg: 'var(--badge-red-bg)',          text: 'var(--badge-red-text)',        border: 'var(--badge-red-text)33' },
    incompleto:{ bg: 'var(--badge-yellow-bg)',       text: 'var(--badge-yellow-text)',     border: 'var(--badge-yellow-text)33' },
    completo:  { bg: 'var(--badge-green-bg)',        text: 'var(--badge-green-text)',      border: 'var(--badge-green-text)33' },
    extra:     { bg: 'var(--badge-blue-bg)',         text: 'var(--badge-blue-text)',       border: 'var(--badge-blue-text)33' },
    feriado:   { bg: 'var(--badge-gray-bg)',         text: 'var(--badge-gray-text)',       border: 'var(--badge-gray-text)33' },
    atestado:  { bg: 'var(--badge-gray-bg)',         text: 'var(--badge-gray-text)',       border: 'var(--badge-gray-text)33' },
  }

  const summarioDia = diaSelecionado ? summaryMap.get(diaSelecionado) : null

  // O `tipo` salvo em cada registro é calculado no momento da marcação, com
  // o conjunto de registros do dia que estava carregado localmente naquele
  // instante — se estava incompleto, o rótulo fica errado pra sempre.
  // Recalcula aqui a partir do conjunto já completo e correto do dia.
  const tiposCorrigidos = useMemo(() => {
    if (!summarioDia) return []
    return atribuirTipos(summarioDia.marcacoes)
  }, [summarioDia])

  return (
    <div className="p-4">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-semibold text-base capitalize" style={{ color: 'var(--text-primary)' }}>
          {format(periodo.fim, 'MMMM yyyy', { locale: ptBR })}
        </h2>
        <div className="flex gap-3 text-xs">
          {[
            { cor: 'var(--badge-green-text)',  label: 'OK' },
            { cor: 'var(--badge-yellow-text)', label: 'Incompleto' },
            { cor: 'var(--badge-red-text)',    label: 'Ausente' },
            { cor: 'var(--badge-blue-text)',   label: 'Extra' },
            { cor: 'var(--badge-gray-text)',   label: 'Feriado/Atestado' },
          ].map(({ cor, label }) => (
            <div key={label} className="flex items-center gap-1">
              <div className="w-2 h-2 rounded-full" style={{ background: cor }} />
              <span style={{ color: 'var(--text-muted)' }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Dias da semana */}
      <div className="grid grid-cols-7 gap-1 mb-1">
        {DIAS_SEMANA.map((d) => (
          <div key={d} className="text-center text-xs py-1 font-medium"
            style={{ color: 'var(--text-faint)' }}>{d}</div>
        ))}
      </div>

      {/* Grade */}
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: primeiroOffset }, (_, i) => <div key={`offset-${i}`} />)}

        {dias.map((dia) => {
          const isoData = format(dia, 'yyyy-MM-dd')
          const status  = statusDia(isoData, dia)
          const isSelected = diaSelecionado === isoData
          const tipoDoDia = diasEspeciais.get(isoData)
          const cor = corStatus[status]

          return (
            <button key={isoData}
              onClick={() => setDiaSelecionado(isSelected ? null : isoData)}
              className="relative aspect-square rounded-xl text-sm font-medium transition-all"
              style={{
                background: cor.bg,
                color: cor.text,
                border: `1px solid ${isSelected ? 'var(--text-primary)' : cor.border}`,
                outline: isSelected ? '2px solid var(--text-primary)' : 'none',
                outlineOffset: '1px',
                cursor: status === 'fds' ? 'default' : 'pointer',
              }}>
              {format(dia, 'd')}
              {tipoDoDia === 'auditorio' && (
                <Clock size={10} className="absolute top-0.5 right-0.5" style={{ color: cor.text, opacity: 0.8 }} />
              )}
              {(tipoDoDia === 'feriado' || tipoDoDia === 'atestado') && (
                <span className="absolute top-0.5 right-1 text-[9px] font-bold" style={{ color: cor.text, opacity: 0.8 }}>
                  {tipoDoDia === 'feriado' ? 'F' : 'A'}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Detalhe */}
      {diaSelecionado && (
        <div className="mt-4 card relative">
          <button onClick={() => setDiaSelecionado(null)}
            className="absolute top-3 right-3 transition-colors"
            style={{ color: 'var(--text-muted)' }}>
            <X size={16} />
          </button>

          <p className="font-semibold text-sm capitalize mb-1" style={{ color: 'var(--text-primary)' }}>
            {formatDataLonga(diaSelecionado)}
          </p>

          <TurnoSeletor
            tipoAtual={diasEspeciais.get(diaSelecionado)}
            disabled={alterandoTurno}
            onEscolher={async (tipo) => {
              setAlterandoTurno(true)
              try {
                if (tipo === null) await desmarcarTurnoEspecial(diaSelecionado)
                else await marcarTurnoEspecial(diaSelecionado, tipo)
              } finally {
                setAlterandoTurno(false)
              }
            }}
          />

          {summarioDia && summarioDia.marcacoes.length === 0 && (summarioDia.status === 'feriado' || summarioDia.status === 'atestado') ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {summarioDia.status === 'feriado' ? 'Feriado — nenhuma marcação esperada.' : 'Atestado — nenhuma marcação esperada.'}
            </p>
          ) : summarioDia ? (
            <div className="space-y-2">
              {summarioDia.marcacoes.map((m, i) => (
                <div key={m.id} className="flex items-center justify-between rounded-xl px-3 py-2"
                  style={{ background: 'var(--bg-overlay)', border: '1px solid var(--border)' }}>
                  <div>
                    <span className="text-base font-mono font-semibold"
                      style={{ color: 'var(--text-primary)' }}>
                      {m.hora.slice(0, 5)}
                    </span>
                    <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>
                      {labelTipo(tiposCorrigidos[i] ?? m.tipo)}
                    </span>
                  </div>
                  <span className="badge-gray">{m.origem}</span>
                </div>
              ))}

              {(summarioDia.banco_horas > 0 || summarioDia.hora_extra > 0 || summarioDia.horas_a_pagar > 0) && (
                <div className="mt-2 pt-2 flex gap-4 text-xs flex-wrap"
                  style={{ borderTop: '1px solid var(--border)' }}>
                  {summarioDia.horas_a_pagar > 0 && (
                    <span style={{ color: 'var(--badge-red-text)' }}>
                      A pagar: {minutosParaLabel(summarioDia.horas_a_pagar)}
                    </span>
                  )}
                  {summarioDia.banco_horas > 0 && (
                    <span style={{ color: 'var(--badge-yellow-text)' }}>
                      Banco: {minutosParaLabel(summarioDia.banco_horas)}
                    </span>
                  )}
                  {summarioDia.hora_extra > 0 && (
                    <span style={{ color: 'var(--badge-red-text)' }}>
                      Extra: {minutosParaLabel(summarioDia.hora_extra)}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              Nenhuma marcação registrada
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Seletor de jornada do dia ────────────────────────────────────────────────
// Padrão = sem marcação (remove o registro de turno especial, se houver).
// Auditório = 13h-17h e 19h-22h, com a mesma tolerância de ±5min do padrão.
// Livre = isenção total (banco/extra/intrajornada/déficit zerados), mas
//         ainda soa como dia útil pendente se não houver marcação.
// Feriado/Atestado = isenção total + o dia não conta como pendência nem
//                    entra no total de dias úteis do período.
const OPCOES_TURNO: { tipo: TipoTurno | null; label: string; descricao: string }[] = [
  { tipo: null,          label: 'Padrão',    descricao: '08h-12h e 14h-18h' },
  { tipo: 'auditorio',   label: 'Auditório', descricao: '13h-17h e 19h-22h' },
  { tipo: 'livre',       label: 'Livre',     descricao: 'sem cálculo de banco/extra' },
  { tipo: 'feriado',     label: 'Feriado',   descricao: 'não entra no total de dias úteis' },
  { tipo: 'atestado',    label: 'Atestado',  descricao: 'não entra no total de dias úteis' },
]

function TurnoSeletor({ tipoAtual, disabled, onEscolher }: {
  tipoAtual: TipoTurno | undefined
  disabled: boolean
  onEscolher: (tipo: TipoTurno | null) => void
}) {
  const atual = tipoAtual ?? null
  return (
    <div className="mb-3">
      <p className="text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>Jornada do dia</p>
      <div className="flex gap-1.5 flex-wrap">
        {OPCOES_TURNO.map(({ tipo, label }) => {
          const selecionado = tipo === atual
          return (
            <button
              key={label}
              disabled={disabled}
              onClick={() => onEscolher(tipo)}
              className="text-xs flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-50"
              style={{
                background: selecionado ? 'var(--badge-blue-bg)' : 'var(--bg-overlay)',
                color: selecionado ? 'var(--badge-blue-text)' : 'var(--text-muted)',
                border: `1px solid ${selecionado ? 'var(--badge-blue-text)55' : 'var(--border)'}`,
              }}
            >
              {tipo && <Clock size={11} />}
              {label}
            </button>
          )
        })}
      </div>
      {atual && (
        <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
          {OPCOES_TURNO.find((o) => o.tipo === atual)?.descricao}
        </p>
      )}
    </div>
  )
}

function labelTipo(tipo: string): string {
  const mapa: Record<string, string> = {
    entrada_manha: 'Entrada manhã',
    saida_manha:   'Saída manhã',
    entrada_tarde: 'Entrada tarde',
    saida_tarde:   'Saída tarde',
    entrada_noite: 'Entrada noite',
    saida_noite:   'Saída noite',
  }
  return mapa[tipo] ?? tipo
}
