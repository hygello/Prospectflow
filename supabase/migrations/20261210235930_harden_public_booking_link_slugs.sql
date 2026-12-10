-- Public booking URLs are bearer capabilities because this endpoint intentionally
-- has verify_jwt disabled. Replace short/user-chosen slugs with high-entropy tokens.
UPDATE public.meeting_booking_links
SET slug =
  (CASE
    WHEN length(trim(both '-' from left(regexp_replace(lower(slug), '[^a-z0-9-]+', '-', 'g'), 80))) >= 3
      THEN trim(both '-' from left(regexp_replace(lower(slug), '[^a-z0-9-]+', '-', 'g'), 80))
    ELSE 'booking'
  END)
  || '-' || replace(gen_random_uuid()::text, '-', '')
WHERE slug !~ '-[0-9a-f]{32}$';
