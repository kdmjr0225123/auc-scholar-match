-- Pipeline hygiene (2026-12-23 live audit: 69 active, 5 past-deadline still
-- active, 16 active with NULL deadline, no dedupe on name+provider).
--
-- 1. Retire the legacy scholarship-quality-check cron. It hard-deleted live
--    rows for any gate failure (missing deadline, bare "captcha" in body),
--    fighting scholarship-audit's "live rows are never deleted" policy and
--    running first each morning. The function itself is softened in the
--    same PR (soft-quarantine on hard failures only) and stays deployable
--    for manual runs, but scholarship-audit (11:30 UTC daily) is now the
--    single scheduled gatekeeper; it already deactivates past-deadline and
--    hard-failing live rows.
SELECT cron.unschedule('scholarship-quality-check')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'scholarship-quality-check');

-- 2. Deactivate active rows whose deadline has already passed (5 at audit
--    time). Date-only deadlines stay live through their day, matching
--    scholarship-audit's testDeadlineLive. NULL deadlines are left alone:
--    they may be rolling awards; the admin console now counts them.
UPDATE public.scholarships
SET is_active = false,
    pipeline_status = 'quarantined',
    quarantine_reason = 'Deadline has passed (pipeline hygiene cleanup 2026-12-23)'
WHERE is_active = true
  AND deadline IS NOT NULL
  AND deadline < CURRENT_DATE;

-- 3. Dedupe backstop: one active row per normalized name+provider, so the
--    same award staged twice cannot promote twice and double-count in the
--    listed total. scholarship-audit checks this before promotion; this
--    partial unique index catches races. If duplicates already exist among
--    active rows, skip index creation with a notice instead of failing the
--    migration -- resolve duplicates, then create the index manually:
--      CREATE UNIQUE INDEX scholarships_active_name_provider_uidx
--        ON public.scholarships (lower(trim(name)), lower(trim(coalesce(provider, ''))))
--        WHERE is_active;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.scholarships
    WHERE is_active
    GROUP BY lower(trim(name)), lower(trim(coalesce(provider, '')))
    HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'Active duplicate name+provider rows exist; skipping unique index. Resolve duplicates, then create scholarships_active_name_provider_uidx manually.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS scholarships_active_name_provider_uidx
      ON public.scholarships (lower(trim(name)), lower(trim(coalesce(provider, ''))))
      WHERE is_active;
  END IF;
END;
$$;
