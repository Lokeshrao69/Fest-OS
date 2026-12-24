-- A festival has five entry points. Everywhere else is open once you are through the Main Gate, so it has no scanner
-- and no head count. venues.zone names the entry point; NULL means nobody is scanned there.
ALTER TABLE venues DROP CONSTRAINT venues_zone_check;
ALTER TABLE venues ALTER COLUMN zone DROP NOT NULL, ALTER COLUMN zone DROP DEFAULT;
UPDATE venues SET zone = CASE WHEN category = 'gate' THEN 'campus' WHEN zone = 'backstage' THEN 'backstage'
  WHEN slug = 'main-auditorium' THEN 'auditorium' WHEN slug = 'library-lawns' THEN 'lawns' END;
UPDATE venues SET map_node = 'main-gate' WHERE map_node = 'gate-north';
ALTER TABLE venues ADD CONSTRAINT venues_zone_check CHECK (zone IN ('campus','auditorium','lawns','backstage','pit'));
CREATE UNIQUE INDEX one_venue_per_entry_point ON venues (festival_id, zone) WHERE zone IS NOT NULL;

-- Passes list the entry points they open.
UPDATE passes SET zones = ARRAY['campus','auditorium','lawns']
  || CASE WHEN 'vip' = ANY(zones) THEN ARRAY['pit'] ELSE '{}'::text[] END
  || CASE WHEN 'backstage' = ANY(zones) THEN ARRAY['backstage'] ELSE '{}'::text[] END;
ALTER TABLE passes ADD CONSTRAINT passes_zones_check CHECK (zones <@ ARRAY['campus','auditorium','lawns','backstage','pit']);

-- Venues that lost their scanner cannot be scanned out of, so close any open stay there. Scan history is kept.
UPDATE admissions a SET exited_at = greatest(now(), a.entered_at), exit_reason = 'transfer' FROM venues v
  WHERE v.id = a.venue_id AND v.zone IS NULL AND a.exited_at IS NULL;
UPDATE venues SET occupancy = 0, admissions_paused = false WHERE zone IS NULL;
