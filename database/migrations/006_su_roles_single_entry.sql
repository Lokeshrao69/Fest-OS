-- Student Union roles. What each may do is listed in packages/shared/src/constants.ts.
ALTER TABLE festival_memberships DROP CONSTRAINT festival_memberships_role_check;
ALTER TABLE festival_memberships ADD CONSTRAINT festival_memberships_role_check
  CHECK (role IN ('attendee','club','vendor','admin','security','guest','su_president','su_gensec','su_cultsec'));

-- A fest day runs from 6 am to 6 am, so a show that ends after midnight still belongs to the evening it began.
CREATE FUNCTION fest_day(at timestamptz, tz text) RETURNS date LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT ((at AT TIME ZONE tz) - interval '6 hours')::date $$;

-- Stages admit an audience pass once per fest day. Staff can allow one more entry, which marks the earlier one here.
ALTER TABLE admissions ADD COLUMN readmit boolean NOT NULL DEFAULT false;
CREATE INDEX admissions_pass_idx ON admissions (pass_id, venue_id);
