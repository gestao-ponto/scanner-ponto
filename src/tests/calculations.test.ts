/**
 * Testes unitários — cálculos de ponto com tolerância de ±5min
 * Executar: npx vitest run
 */

import { describe, it, expect } from 'vitest'
import {
  calcularResumoDiario,
  atribuirTipos,
  _JORNADA,
} from '@/features/work-records/calculations'
import type { WorkRecord } from '@/types'

function r(hora: string, idx = 0): WorkRecord {
  return {
    id: `t${idx}`,
    user_id: 'u',
    data: '2026-06-04',
    hora,
    tipo: 'entrada_manha',
    origem: 'manual',
    criado_at: '',
    sincronizado: true,
  }
}

// ─── atribuirTipos ────────────────────────────────────────────────────────────

describe('atribuirTipos', () => {
  it('4 marcações → ordem correta', () => {
    const tipos = atribuirTipos([
      { hora: '08:00' }, { hora: '12:00' },
      { hora: '14:00' }, { hora: '18:00' },
    ])
    expect(tipos).toEqual([
      'entrada_manha', 'saida_manha',
      'entrada_tarde', 'saida_tarde',
    ])
  })

  it('chegada atrasada (08:14, fora da zona de entrada) → ainda rotulada como entrada', () => {
    const tipos = atribuirTipos([
      { hora: '08:14' }, { hora: '11:58' },
      { hora: '13:45' }, { hora: '17:56' },
    ])
    expect(tipos[0]).toBe('entrada_manha')
    expect(tipos[3]).toBe('saida_tarde')
  })

  it('saída antecipada antes do almoço (zona 08:06-11:54, posição ímpar) → saida_manha', () => {
    const tipos = atribuirTipos([
      { hora: '08:00' }, { hora: '10:30' },
    ])
    expect(tipos[0]).toBe('entrada_manha')
    expect(tipos[1]).toBe('saida_manha')
  })
})

// ─── Tolerância de entrada ────────────────────────────────────────────────────

describe('Tolerância de entrada (08:00 ±5min)', () => {
  it('07:55 → dentro da tolerância, sem anomalia', () => {
    const r1 = calcularResumoDiario([r('07:55', 1), r('18:00', 2)])
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })

  it('08:00 → normal', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('18:00', 2)])
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })

  it('08:05 → dentro da tolerância', () => {
    const r1 = calcularResumoDiario([r('08:05', 1), r('18:00', 2)])
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })
})

// ─── Tolerância de saída ──────────────────────────────────────────────────────

describe('Tolerância de saída (18:00 ±5min)', () => {
  it('17:55 → dentro da tolerância, sem banco', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('17:55', 2)])
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })

  it('18:05 → dentro da tolerância, sem banco', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('18:05', 2)])
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })

  it('18:06 → 1 min de banco', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('18:06', 2)])
    expect(r1.banco_horas).toBe(1)
    expect(r1.hora_extra).toBe(0)
  })

  it('19:05 → 60 min de banco', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('19:05', 2)])
    expect(r1.banco_horas).toBe(60)
    expect(r1.hora_extra).toBe(0)
  })
})

// ─── Banco de horas ───────────────────────────────────────────────────────────

describe('Banco de horas (18:06 – 20:05)', () => {
  it('saída 20:05 → banco = 120min, extra = 0', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('20:05', 2)])
    expect(r1.banco_horas).toBe(120)
    expect(r1.hora_extra).toBe(0)
  })

  it('banco máximo é 120min', () => {
    // Saída qualquer além de 20:05 — banco não cresce além de 120
    const r1 = calcularResumoDiario([r('08:00', 1), r('21:00', 2)])
    expect(r1.banco_horas).toBe(120)
  })
})

// ─── Turno especial ───────────────────────────────────────────────────────────

describe('Turno especial — livre (jornada padrão não se aplica)', () => {
  it('saída 22:00 num dia normal → banco/extra conforme jornada padrão', () => {
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:00', 2), r('18:00', 3), r('22:00', 4),
    ])
    expect(r1.hora_extra).toBeGreaterThan(0)
  })

  it('mesmo dia marcado como turno livre → sem banco/extra/intrajornada', () => {
    const r1 = calcularResumoDiario(
      [r('08:00', 1), r('12:00', 2), r('18:00', 3), r('22:00', 4)],
      'livre'
    )
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
    expect(r1.intrajornada).toBe(0)
    expect(r1.tipo_turno).toBe('livre')
  })

  it('turno livre ainda soma horas trabalhadas normalmente', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('12:00', 2)], 'livre')
    expect(r1.horas_trabalhadas).toBe(240)
  })
})

// ─── Turno especial — auditório ────────────────────────────────────────────────

describe('Turno especial — auditório (13h-17h e 19h-22h)', () => {
  it('jornada completa e pontual → sem banco/extra/déficit', () => {
    const r1 = calcularResumoDiario(
      [r('13:00', 1), r('17:00', 2), r('19:00', 3), r('22:00', 4)],
      'auditorio'
    )
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
    expect(r1.horas_a_pagar).toBe(0)
    expect(r1.horas_trabalhadas).toBe(420) // 4h + 3h = 7h
    expect(r1.tipo_turno).toBe('auditorio')
  })

  it('os mesmos horários avaliados pela jornada padrão dariam banco/extra', () => {
    const r1 = calcularResumoDiario([
      r('13:00', 1), r('17:00', 2), r('19:00', 3), r('22:00', 4),
    ])
    expect(r1.banco_horas).toBeGreaterThan(0)
  })

  it('saiu 30min depois (22:30) → 30min de banco no turno auditório', () => {
    const r1 = calcularResumoDiario(
      [r('13:00', 1), r('17:00', 2), r('19:00', 3), r('22:30', 4)],
      'auditorio'
    )
    expect(r1.banco_horas).toBe(25) // 22:30 - 22:05 (tolerância) = 25min
  })

  it('chegou às 13:04 (dentro da tolerância) → sem déficit', () => {
    const r1 = calcularResumoDiario(
      [r('13:04', 1), r('17:00', 2), r('19:00', 3), r('22:00', 4)],
      'auditorio'
    )
    expect(r1.horas_a_pagar).toBe(0)
  })

  it('saiu às 21:30 (30min antes) → 30min a pagar', () => {
    const r1 = calcularResumoDiario(
      [r('13:00', 1), r('17:00', 2), r('19:00', 3), r('21:30', 4)],
      'auditorio'
    )
    expect(r1.horas_a_pagar).toBe(30)
  })

  it('voltou do intervalo às 18:40 (20min antes de 19h) → 20min de intrajornada/extra, não 15', () => {
    const r1 = calcularResumoDiario(
      [r('13:00', 1), r('17:00', 2), r('18:40', 3), r('21:55', 4)],
      'auditorio'
    )
    expect(r1.intrajornada).toBe(20)
    expect(r1.hora_extra).toBe(20)
    expect(r1.banco_horas).toBe(0)
  })
})

// ─── Feriado / Atestado ─────────────────────────────────────────────────────────

describe('Feriado e atestado', () => {
  it('feriado sem nenhuma marcação → status "feriado", não "ausente"', () => {
    const r1 = calcularResumoDiario([], 'feriado', '2026-11-20')
    expect(r1.status).toBe('feriado')
    expect(r1.data).toBe('2026-11-20')
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
    expect(r1.horas_a_pagar).toBe(0)
  })

  it('atestado sem nenhuma marcação → status "atestado", não "ausente"', () => {
    const r1 = calcularResumoDiario([], 'atestado', '2026-11-21')
    expect(r1.status).toBe('atestado')
    expect(r1.horas_a_pagar).toBe(0)
  })

  it('atestado com marcação parcial (saiu de atestado no meio do dia) → status continua "atestado"', () => {
    const r1 = calcularResumoDiario(
      [r('08:00', 1), r('10:00', 2), r('14:00', 3), r('18:00', 4)],
      'atestado'
    )
    expect(r1.status).toBe('atestado')
    expect(r1.banco_horas).toBe(0)
    expect(r1.hora_extra).toBe(0)
    expect(r1.horas_trabalhadas).toBeGreaterThan(0)
  })

  it('sem tipo nenhum (dia normal) e 0 marcações → continua "ausente"', () => {
    const r1 = calcularResumoDiario([])
    expect(r1.status).toBe('ausente')
  })
})

// ─── Hora extra ───────────────────────────────────────────────────────────────

describe('Hora extra (após 20:05)', () => {
  it('saída 20:06 → banco = 120min, extra = 1min', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('20:06', 2)])
    expect(r1.banco_horas).toBe(120)
    expect(r1.hora_extra).toBe(1)
  })

  it('saída 20:45 → banco = 120min, extra = 40min', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('20:45', 2)])
    expect(r1.banco_horas).toBe(120)
    expect(r1.hora_extra).toBe(40)
  })

  it('saída 21:05 → banco = 120min, extra = 60min', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('21:05', 2)])
    expect(r1.banco_horas).toBe(120)
    expect(r1.hora_extra).toBe(60)
  })
})

// ─── Intrajornada ─────────────────────────────────────────────────────────────

describe('Intrajornada (12:00 – 14:00 = hora extra)', () => {
  it('marcações 08:00→12:15 e 13:20→18:00 → 55min de intrajornada (desvio integral, fora da tolerância)', () => {
    // A tolerância só perdoa desvios DENTRO da banda de 5min — fora dela, o
    // desvio conta por inteiro contra o horário nominal [12:00,14:00], não
    // contra uma janela encolhida em 5min de cada lado.
    // Par1: 08:00→12:15 — sobreposição com [12:00-14:00] = 15min
    // Par2: 13:20→18:00 — sobreposição com [12:00-14:00] = 40min
    // Total intrajornada = 55min
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:15', 2),
      r('13:20', 3), r('18:00', 4),
    ])
    expect(r1.intrajornada).toBe(55)
    expect(r1.hora_extra).toBe(55)
  })

  it('retorno do almoço 1min antes do horário (13:59, dentro da tolerância) → sem intrajornada', () => {
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:00', 2),
      r('13:59', 3), r('18:00', 4),
    ])
    expect(r1.intrajornada).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })

  it('sem marcação no intervalo → intrajornada = 0', () => {
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:00', 2),
      r('14:00', 3), r('18:00', 4),
    ])
    expect(r1.intrajornada).toBe(0)
    expect(r1.hora_extra).toBe(0)
  })
})

// ─── Status do dia ────────────────────────────────────────────────────────────

describe('Status do dia', () => {
  it('0 marcações → ausente', () => {
    const r1 = calcularResumoDiario([])
    expect(r1.status).toBe('ausente')
  })

  it('1 marcação → incompleto', () => {
    const r1 = calcularResumoDiario([r('08:00', 1)])
    expect(r1.status).toBe('incompleto')
  })

  it('2 marcações normais → incompleto (sem banco/extra)', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('18:00', 2)])
    expect(r1.status).toBe('incompleto')
  })

  it('4 marcações → completo', () => {
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:00', 2),
      r('14:00', 3), r('18:00', 4),
    ])
    expect(r1.status).toBe('completo')
  })

  it('2 marcações com banco → completo', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('19:00', 2)])
    expect(r1.status).toBe('completo')
  })
})

// ─── Horas a pagar (déficit dentro do expediente padrão) ──────────────────────

describe('Horas a pagar', () => {
  it('jornada completa e pontual → 0 a pagar', () => {
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:00', 2), r('14:00', 3), r('18:00', 4),
    ])
    expect(r1.horas_a_pagar).toBe(0)
  })

  it('2 marcações 08:00→18:00 → 0 a pagar (almoço já implícito)', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('18:00', 2)])
    expect(r1.horas_a_pagar).toBe(0)
  })

  it('chegou às 08:30 → 30min a pagar', () => {
    const r1 = calcularResumoDiario([
      r('08:30', 1), r('12:00', 2), r('14:00', 3), r('18:00', 4),
    ])
    expect(r1.horas_a_pagar).toBe(30)
  })

  it('chegou às 08:04 (dentro da tolerância) → 0 a pagar', () => {
    const r1 = calcularResumoDiario([
      r('08:04', 1), r('12:00', 2), r('14:00', 3), r('18:00', 4),
    ])
    expect(r1.horas_a_pagar).toBe(0)
  })

  it('saiu às 17:30 → 30min a pagar', () => {
    const r1 = calcularResumoDiario([
      r('08:00', 1), r('12:00', 2), r('14:00', 3), r('17:30', 4),
    ])
    expect(r1.horas_a_pagar).toBe(30)
  })

  it('só bateu de manhã, sem tarde → 240min a pagar', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('12:00', 2)])
    expect(r1.horas_a_pagar).toBe(240)
  })

  it('ausente total (0 marcações) → 480min a pagar', () => {
    const r1 = calcularResumoDiario([])
    expect(r1.horas_a_pagar).toBe(480)
  })

  it('turno livre → 0 a pagar mesmo com jornada bem diferente', () => {
    const r1 = calcularResumoDiario([r('08:00', 1), r('12:00', 2)], 'livre')
    expect(r1.horas_a_pagar).toBe(0)
  })
})

// ─── Constantes exportadas ────────────────────────────────────────────────────

describe('Constantes de tolerância', () => {
  it('INICIO_BANCO = 1085 (18:05)', () => {
    expect(_JORNADA.INICIO_BANCO).toBe(1085)
  })

  it('INICIO_EXTRA = 1205 (20:05)', () => {
    expect(_JORNADA.INICIO_EXTRA).toBe(1205)
  })

  it('ENTRADA_MIN = 475 (07:55)', () => {
    expect(_JORNADA.ENTRADA_MIN).toBe(475)
  })

  it('ENTRADA_MAX = 485 (08:05)', () => {
    expect(_JORNADA.ENTRADA_MAX).toBe(485)
  })

  it('SAIDA_NORMAL_MIN = 1075 (17:55)', () => {
    expect(_JORNADA.SAIDA_NORMAL_MIN).toBe(1075)
  })

  it('SAIDA_NORMAL_MAX = 1085 (18:05)', () => {
    expect(_JORNADA.SAIDA_NORMAL_MAX).toBe(1085)
  })
})
