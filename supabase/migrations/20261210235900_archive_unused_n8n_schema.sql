-- Preserve the unused n8n schema as a reversible in-database archive.
-- This keeps all tables, rows, indexes, sequences, and schema objects intact
-- while removing the active schema name used by the retired integration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'n8n') THEN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'n8n_backup_20261210') THEN
      RAISE EXCEPTION 'n8n_backup_20261210 already exists; inspect it before archiving n8n';
    END IF;
    EXECUTE 'ALTER SCHEMA n8n RENAME TO n8n_backup_20261210';
  END IF;
END
$$;
