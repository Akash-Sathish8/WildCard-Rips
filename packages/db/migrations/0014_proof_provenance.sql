ALTER TABLE "pulls" ADD COLUMN "proof_provenance" jsonb;--> statement-breakpoint
-- A pull's proof provenance is written with the pull and never changed afterwards. Releases that
-- do not know the column never write it, so they are unaffected.
CREATE OR REPLACE FUNCTION pulls_guard_proof_provenance() RETURNS trigger AS $$
BEGIN
  IF NEW.proof_provenance IS DISTINCT FROM OLD.proof_provenance THEN
    RAISE EXCEPTION 'pulls.proof_provenance is written once with the pull and cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER pulls_proof_provenance_immutable
  BEFORE UPDATE OF proof_provenance ON pulls
  FOR EACH ROW EXECUTE FUNCTION pulls_guard_proof_provenance();
