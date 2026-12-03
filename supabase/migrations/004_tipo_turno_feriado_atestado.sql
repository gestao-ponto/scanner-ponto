-- ============================================================
-- Adiciona 'feriado' e 'atestado' como tipos de dia especial —
-- dias sem marcação esperada, que não devem contar como pendência
-- Executar no SQL Editor do projeto Supabase
-- ============================================================

ALTER TABLE special_shift_days DROP CONSTRAINT IF EXISTS special_shift_days_tipo_check;

ALTER TABLE special_shift_days
  ADD CONSTRAINT special_shift_days_tipo_check
  CHECK (tipo IN ('livre', 'auditorio', 'feriado', 'atestado'));
