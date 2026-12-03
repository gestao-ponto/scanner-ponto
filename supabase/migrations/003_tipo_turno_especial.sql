-- ============================================================
-- Tipo de turno especial — distingue isenção total (livre) de um
-- segundo horário de referência com tolerância própria (auditório)
-- Executar no SQL Editor do projeto Supabase
-- ============================================================

ALTER TABLE special_shift_days
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'livre'
  CHECK (tipo IN ('livre', 'auditorio'));
