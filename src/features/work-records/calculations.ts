import type { WorkRecord, DailySummary, TipoMarcacao, TipoTurno, StatusDia } from '@/types'
import { horaParaMinutos } from '@/utils/timeUtils'

// ─── Tolerância: ±5 minutos em cada ponto de qualquer jornada ────────────────
const TOL = 5

// ─── Jornada: os 4 horários de referência de um turno + limites derivados ───
// Duas jornadas existem hoje: a padrão (08h-12h/14h-18h) e a do auditório
// (13h-17h/19h-22h, usada nos dias de evento, por pedido do usuário — ver
// marcação de turno especial no Calendário). Toda a lógica de banco/hora-
// extra/intrajornada/déficit é escrita contra uma Jornada genérica, nunca
// contra os horários padrão hardcoded, pra funcionar com qualquer uma delas.
interface Jornada {
  entrada: number         // início do expediente
  saidaIntervalo: number  // início do intervalo (almoço/jantar)
  retornoIntervalo: number// fim do intervalo
  saidaFinal: number      // fim do expediente
  entradaMin: number; entradaMax: number
  saidaIntervaloMin: number; saidaIntervaloMax: number
  retornoIntervaloMin: number; retornoIntervaloMax: number
  saidaFinalMin: number; saidaFinalMax: number
  inicioBanco: number     // a partir daqui conta banco de horas
  inicioExtra: number     // a partir daqui (banco já no teto de 2h) conta hora extra
}

function criarJornada(entrada: number, saidaIntervalo: number, retornoIntervalo: number, saidaFinal: number): Jornada {
  const saidaFinalMax = saidaFinal + TOL
  return {
    entrada, saidaIntervalo, retornoIntervalo, saidaFinal,
    entradaMin: entrada - TOL, entradaMax: entrada + TOL,
    saidaIntervaloMin: saidaIntervalo - TOL, saidaIntervaloMax: saidaIntervalo + TOL,
    retornoIntervaloMin: retornoIntervalo - TOL, retornoIntervaloMax: retornoIntervalo + TOL,
    saidaFinalMin: saidaFinal - TOL, saidaFinalMax,
    inicioBanco: saidaFinalMax,            // ex.: 18:05
    inicioExtra: saidaFinal + 120 + TOL,   // 2h de banco + tolerância, ex.: 20:05
  }
}

// Jornada padrão: 08:00-12:00 e 14:00-18:00
const JORNADA_PADRAO = criarJornada(
  horaParaMinutos('08:00'), horaParaMinutos('12:00'),
  horaParaMinutos('14:00'), horaParaMinutos('18:00')
)

// Jornada do auditório: 13:00-17:00 e 19:00-22:00 (7h — confirmado com o
// usuário que a carga desse turno é mesmo 7h, não 8h)
const JORNADA_AUDITORIO = criarJornada(
  horaParaMinutos('13:00'), horaParaMinutos('17:00'),
  horaParaMinutos('19:00'), horaParaMinutos('22:00')
)

// 'livre'/'feriado'/'atestado' isentam o dia de qualquer cálculo de
// banco/extra/intrajornada/déficit — a diferença entre eles é só o status
// exibido (ver STATUS_FIXO_POR_TIPO logo abaixo).
function jornadaDoTipoTurno(tipoTurno?: TipoTurno): Jornada | null {
  if (tipoTurno === 'auditorio') return JORNADA_AUDITORIO
  if (tipoTurno === 'livre' || tipoTurno === 'feriado' || tipoTurno === 'atestado') return null
  return JORNADA_PADRAO
}

// Feriado/atestado têm status fixo — mesmo sem nenhuma marcação, o dia não
// deve aparecer como "ausente"/"incompleto" (isso soa como pendência de
// ponto, quando na verdade não havia expediente esperado naquele dia).
const STATUS_FIXO_POR_TIPO: Partial<Record<TipoTurno, StatusDia>> = {
  feriado: 'feriado',
  atestado: 'atestado',
}

// "Encaixa" um horário no ponto da jornada mais próximo se estiver dentro da
// banda de ±5min dele — usado pra não cobrar déficit de alguém que bateu
// o ponto 1-5min antes/depois do horário certo (mesma tolerância aplicada
// em todo o resto do app). As quatro bandas de uma jornada não se sobrepõem
// entre si, então isso é seguro de aplicar em qualquer horário de entrada ou saída.
function encaixarNaTolerancia(minuto: number, jornada: Jornada): number {
  if (minuto >= jornada.entradaMin         && minuto <= jornada.entradaMax)         return jornada.entrada
  if (minuto >= jornada.saidaIntervaloMin  && minuto <= jornada.saidaIntervaloMax)  return jornada.saidaIntervalo
  if (minuto >= jornada.retornoIntervaloMin && minuto <= jornada.retornoIntervaloMax) return jornada.retornoIntervalo
  if (minuto >= jornada.saidaFinalMin      && minuto <= jornada.saidaFinalMax)      return jornada.saidaFinal
  return minuto
}

// ─── Mapeamento de marcação por posição (fallback) ────────────────────────────
const TIPOS_ORDEM: TipoMarcacao[] = [
  'entrada_manha',
  'saida_manha',
  'entrada_tarde',
  'saida_tarde',
  'entrada_noite',
  'saida_noite',
]

// ─── Classificar tipo pelo horário ────────────────────────────────────────────
//
// Cada horário pertence a uma "zona" definida pelas janelas de tolerância.
// Dentro da zona, a alternância entrada/saída usa a paridade do índice ordinal.
//
// Zonas:
//   07:55–08:05  → entrada_manha  (janela de entrada)
//   08:06–11:54  → saida_manha    (período manhã — só pode estar saindo)
//   11:55–12:05  → saida_manha    (janela saída almoço)
//   13:55–14:05  → entrada_tarde  (janela retorno almoço)
//   14:06–17:54  → entrada_tarde / saida_tarde (por paridade)
//   17:55–18:05  → saida_tarde    (janela saída normal)
//   > 18:05      → entrada_noite / saida_noite (por paridade)
//   12:06–13:54  → fallback posicional (intervalo de almoço — horário incomum)
//
// Classificação de tipo (entrada_manha/saida_tarde/...) é só um rótulo
// cosmético pra exibição (Registros/Calendário) — o cálculo de horas nunca
// usa esse campo, só a posição dos horários (ver calcularResumoDiario). Por
// isso continua sempre contra a jornada padrão, mesmo em dias de auditório:
// generalizar os rótulos pra outra jornada exigiria saber o tipo de turno
// no momento da leitura do OCR, antes de o dia ser marcado, sem ganho real.
function classificarPorHorario(hora: string, posicao: number): TipoMarcacao {
  const min = horaParaMinutos(hora)
  const j = JORNADA_PADRAO

  if (min >= j.entradaMin && min <= j.entradaMax)                     return 'entrada_manha'
  // Essa zona (08:06-11:54) podia ser tanto uma chegada atrasada quanto uma
  // saída antecipada — antes retornava sempre 'saida_manha', rotulando
  // errado qualquer atraso de entrada (ex.: chegar 08:14 virava "Saída
  // manhã"). Usa paridade da posição, igual as outras zonas ambíguas: a
  // 1ª marcação do dia (posição par) é sempre uma entrada.
  if (min > j.entradaMax && min < j.saidaIntervaloMin)                return posicao % 2 === 0 ? 'entrada_manha' : 'saida_manha'
  if (min >= j.saidaIntervaloMin && min <= j.saidaIntervaloMax)       return 'saida_manha'
  if (min >= j.retornoIntervaloMin && min <= j.retornoIntervaloMax)   return 'entrada_tarde'
  if (min > j.retornoIntervaloMax && min < j.saidaFinalMin)           return posicao % 2 === 0 ? 'entrada_tarde' : 'saida_tarde'
  if (min >= j.saidaFinalMin && min <= j.saidaFinalMax)               return 'saida_tarde'
  if (min > j.saidaFinalMax)                                          return posicao % 2 === 0 ? 'entrada_noite' : 'saida_noite'

  // Zona ambígua: intervalo de almoço 12:06–13:54 → fallback posicional
  return TIPOS_ORDEM[posicao % TIPOS_ORDEM.length]
}

export function atribuirTipos(marcacoes: { hora: string }[]): TipoMarcacao[] {
  const comIndice = marcacoes.map((m, indiceOriginal) => ({ ...m, indiceOriginal }))
  const ordenadas = comIndice.sort((a, b) => a.hora.localeCompare(b.hora))

  const tiposPorIndiceOriginal: TipoMarcacao[] = new Array(marcacoes.length)
  ordenadas.forEach((m, i) => {
    tiposPorIndiceOriginal[m.indiceOriginal] = classificarPorHorario(m.hora, i)
  })

  return tiposPorIndiceOriginal
}

// ─── Verificar se marcação está dentro da tolerância de um ponto ──────────────
function dentroDaTolerancia(minutos: number, referencia: number): boolean {
  return minutos >= referencia - TOL && minutos <= referencia + TOL
}

// ─── Calcular banco de horas e hora extra para uma saída ─────────────────────
// Regra (genérica pra qualquer jornada):
//   saída ≤ saidaFinal+5min → sem banco, sem extra
//   depois disso até +2h    → banco
//   além de +2h             → banco no teto + hora extra pelo excedente
function calcularBancoExtra(saida: number, jornada: Jornada): { banco: number; extra: number } {
  if (saida <= jornada.inicioBanco) return { banco: 0, extra: 0 }

  const banco = Math.min(saida - jornada.inicioBanco, jornada.inicioExtra - jornada.inicioBanco)  // máx 120min
  const extra = Math.max(0, saida - jornada.inicioExtra)

  return { banco, extra }
}

// ─── Horas a pagar (déficit dentro da jornada vigente no dia) ─────────────────
//
// Minutos do expediente esperado em que o usuário NÃO esteve presente:
// atraso, saída antecipada, ausência total. Independe de qual par é "1º
// turno" ou "2º turno" — soma a sobreposição de CADA par registrado com as
// duas janelas da jornada, então funciona tanto pra dias com 4 marcações
// quanto pra dias com só 2 (ex.: 08:00→18:00 direto).
function calcularHorasAPagarDoDia(marcacoes: number[], jornada: Jornada | null): number {
  if (!jornada) return 0

  const esperado = (jornada.saidaIntervalo - jornada.entrada) + (jornada.saidaFinal - jornada.retornoIntervalo)

  const pares: Array<[number, number]> = []
  for (let i = 0; i + 1 < marcacoes.length; i += 2) {
    pares.push([marcacoes[i], marcacoes[i + 1]])
  }

  let presente = 0
  for (const [entradaBruta, saidaBruta] of pares) {
    const entrada = encaixarNaTolerancia(entradaBruta, jornada)
    const saida   = encaixarNaTolerancia(saidaBruta, jornada)
    if (saida <= entrada) continue

    presente += Math.max(0, Math.min(saida, jornada.saidaIntervalo) - Math.max(entrada, jornada.entrada))
    presente += Math.max(0, Math.min(saida, jornada.saidaFinal) - Math.max(entrada, jornada.retornoIntervalo))
  }

  presente = Math.min(presente, esperado)
  return Math.max(0, esperado - presente)
}

// ─── Cálculo do resumo diário ─────────────────────────────────────────────────

// `tipoTurno`: qual jornada de referência vale pro dia.
//   undefined/omitido → jornada padrão (08h-12h/14h-18h)
//   'auditorio'       → jornada do auditório (13h-17h/19h-22h), tolerância própria
//   'livre'           → isenção total: nada é contado como banco/extra/
//                        intrajornada/déficit (turno combinado sem horário fixo)
//   'feriado'/'atestado' → isenção total + status fixo (não soa como pendência)
// As horas trabalhadas continuam sendo somadas normalmente em qualquer caso.
// `dataDoDiaVazio`: só é usado quando `records` está vazio (dia de feriado/
// atestado sem nenhuma marcação) — é a única forma de saber de qual dia é
// o resumo, já que não há nenhum WorkRecord pra ler o campo `data`.
export function calcularResumoDiario(
  records: WorkRecord[],
  tipoTurno?: TipoTurno,
  dataDoDiaVazio?: string
): Omit<DailySummary, 'id' | 'user_id'> {
  const jornada = jornadaDoTipoTurno(tipoTurno)
  const statusFixo = tipoTurno ? STATUS_FIXO_POR_TIPO[tipoTurno] : undefined
  const ordenados = [...records].sort((a, b) => a.hora.localeCompare(b.hora))
  const marcacoes = ordenados.map((r) => horaParaMinutos(r.hora))

  let horasTrabalhadas = 0
  let bancoHoras = 0
  let horaExtra = 0
  let intrajornada = 0

  if (marcacoes.length < 2) {
    return {
      data: records[0]?.data ?? dataDoDiaVazio ?? '',
      horas_trabalhadas: 0,
      banco_horas: 0,
      hora_extra: 0,
      intrajornada: 0,
      horas_a_pagar: calcularHorasAPagarDoDia(marcacoes, jornada),
      status: statusFixo ?? (marcacoes.length === 1 ? 'incompleto' : 'ausente'),
      marcacoes: ordenados,
      tipo_turno: tipoTurno,
    }
  }

  // Calcular pares entrada/saída
  const pares: Array<[number, number]> = []
  for (let i = 0; i + 1 < marcacoes.length; i += 2) {
    pares.push([marcacoes[i], marcacoes[i + 1]])
  }

  for (const [entrada, saida] of pares) {
    const duracao = saida - entrada
    if (duracao <= 0) continue

    horasTrabalhadas += duracao

    // ── Intrajornada ──────────────────────────────────────────────────────────
    // Tempo trabalhado dentro do intervalo (almoço/jantar) = hora extra.
    //
    // Regra: "encaixa" entrada/saída na tolerância (como calcularHorasAPagarDoDia
    // já faz) e compara com os horários NOMINAIS do intervalo (ex. 12:00 e
    // 14:00 na jornada padrão) — não com uma janela encolhida em 5min de
    // cada lado. Sair/voltar DENTRO da tolerância conta como "no horário
    // certo" (zero intrajornada), mas qualquer desvio MAIOR que a
    // tolerância conta por inteiro, não desconta o desvio menos 5min.
    // Ex.: voltar às 18:40 de um intervalo até 19:00 são 20min de
    // intrajornada, não 15 — a tolerância é uma banda de perdão, não um
    // deslocamento geral da régua.
    //
    // Com apenas 2 marcações (entrada→saída direto), o intervalo é
    // considerado já descontado — não gera intrajornada.
    // Com 4+ marcações, sobreposição com a janela nominal é intrajornada.
    const temMarcacaoIntervalo = marcacoes.length >= 4
    if (temMarcacaoIntervalo && jornada) {
      const entradaEncaixada = encaixarNaTolerancia(entrada, jornada)
      const saidaEncaixada   = encaixarNaTolerancia(saida, jornada)
      const inicioIntra = Math.max(entradaEncaixada, jornada.saidaIntervalo)
      const fimIntra    = Math.min(saidaEncaixada,   jornada.retornoIntervalo)
      if (inicioIntra < fimIntra) {
        intrajornada += fimIntra - inicioIntra
      }
    }

    // ── Banco e hora extra ────────────────────────────────────────────────────
    if (jornada) {
      const { banco, extra } = calcularBancoExtra(saida, jornada)
      bancoHoras += banco
      horaExtra  += extra
    }
  }

  // Intrajornada também é hora extra
  horaExtra += intrajornada

  const temTodasMarcacoes     = marcacoes.length >= 4
  const temMarcacoesSuficientes = marcacoes.length >= 2
  const status = temTodasMarcacoes
    ? 'completo'
    : temMarcacoesSuficientes
    ? 'incompleto'
    : 'ausente'

  return {
    data: records[0]?.data ?? '',
    horas_trabalhadas: horasTrabalhadas,
    banco_horas: bancoHoras,
    hora_extra: horaExtra,
    intrajornada,
    horas_a_pagar: calcularHorasAPagarDoDia(marcacoes, jornada),
    status: statusFixo ?? ((bancoHoras > 0 || horaExtra > 0) ? 'completo' : status),
    marcacoes: ordenados,
    tipo_turno: tipoTurno,
  }
}

// ─── Agrupamento de records por dia ──────────────────────────────────────────

export function agruparPorDia(records: WorkRecord[]): Map<string, WorkRecord[]> {
  const mapa = new Map<string, WorkRecord[]>()
  for (const r of records) {
    const lista = mapa.get(r.data) ?? []
    lista.push(r)
    mapa.set(r.data, lista)
  }
  return mapa
}

// ─── Totais do período ────────────────────────────────────────────────────────

export interface TotaisPeriodo {
  horasTrabalhadas: number
  bancoHoras: number
  horasExtras: number
  intrajornada: number
  horasAPagar: number
}

// Formato YYYY-MM-DD da data local de hoje — mesmo formato de WorkRecord.data
function hojeISO(): string {
  const hoje = new Date()
  const ano = hoje.getFullYear()
  const mes = String(hoje.getMonth() + 1).padStart(2, '0')
  const dia = String(hoje.getDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

export function calcularTotaisPeriodo(
  summaries: Array<Omit<DailySummary, 'id' | 'user_id'>>
): TotaisPeriodo {
  const hoje = hojeISO()

  return summaries.reduce(
    (acc, s) => ({
      horasTrabalhadas: acc.horasTrabalhadas + s.horas_trabalhadas,
      bancoHoras:       acc.bancoHoras       + s.banco_horas,
      horasExtras:      acc.horasExtras      + s.hora_extra,
      intrajornada:     acc.intrajornada     + s.intrajornada,
      // Só soma déficit de dias que já terminaram — um dia em andamento
      // (hoje) ainda não teve chance de completar o expediente.
      horasAPagar:      acc.horasAPagar      + (s.data < hoje ? s.horas_a_pagar : 0),
    }),
    { horasTrabalhadas: 0, bancoHoras: 0, horasExtras: 0, intrajornada: 0, horasAPagar: 0 }
  )
}

// ─── Detectar se dia precisa de autorização ───────────────────────────────────

export function precisaAutorizacao(
  summary: Omit<DailySummary, 'id' | 'user_id'>
): boolean {
  return summary.banco_horas > 0 || summary.hora_extra > 0
}

// ─── Calcular horário início/fim para autorização ─────────────────────────────

export function calcularHorarioAutorizacao(
  records: WorkRecord[]
): { inicio: string; fim: string } | null {
  if (records.length < 2) return null
  const ordenados = [...records].sort((a, b) => a.hora.localeCompare(b.hora))
  return {
    inicio: ordenados[0].hora,
    fim:    ordenados[ordenados.length - 1].hora,
  }
}

// ─── Exportar constantes para uso nos testes ─────────────────────────────────
export const _JORNADA = {
  ENTRADA_MIN: JORNADA_PADRAO.entradaMin, ENTRADA_MAX: JORNADA_PADRAO.entradaMax,
  SAIDA_ALMOCO_MIN: JORNADA_PADRAO.saidaIntervaloMin, SAIDA_ALMOCO_MAX: JORNADA_PADRAO.saidaIntervaloMax,
  RETORNO_ALMOCO_MIN: JORNADA_PADRAO.retornoIntervaloMin, RETORNO_ALMOCO_MAX: JORNADA_PADRAO.retornoIntervaloMax,
  SAIDA_NORMAL_MIN: JORNADA_PADRAO.saidaFinalMin, SAIDA_NORMAL_MAX: JORNADA_PADRAO.saidaFinalMax,
  INICIO_BANCO: JORNADA_PADRAO.inicioBanco, INICIO_EXTRA: JORNADA_PADRAO.inicioExtra,
}
export const _JORNADA_AUDITORIO = {
  ENTRADA_MIN: JORNADA_AUDITORIO.entradaMin, ENTRADA_MAX: JORNADA_AUDITORIO.entradaMax,
  SAIDA_INTERVALO_MIN: JORNADA_AUDITORIO.saidaIntervaloMin, SAIDA_INTERVALO_MAX: JORNADA_AUDITORIO.saidaIntervaloMax,
  RETORNO_INTERVALO_MIN: JORNADA_AUDITORIO.retornoIntervaloMin, RETORNO_INTERVALO_MAX: JORNADA_AUDITORIO.retornoIntervaloMax,
  SAIDA_FINAL_MIN: JORNADA_AUDITORIO.saidaFinalMin, SAIDA_FINAL_MAX: JORNADA_AUDITORIO.saidaFinalMax,
  INICIO_BANCO: JORNADA_AUDITORIO.inicioBanco, INICIO_EXTRA: JORNADA_AUDITORIO.inicioExtra,
}
