-- Operational snapshots reference the authoritative version registry by SHA-256.
-- Keep all formal versions in the owning plan, without duplicating them at every edit.
begin;
create or replace function elite_private.tc_compact_gantt_snapshot() returns trigger language plpgsql set search_path='' as $$
begin
 if new.snapshot ? 'reference_versions' then
  new.snapshot:=(new.snapshot-'reference_versions')||jsonb_build_object('reference_fingerprint',encode(sha256(convert_to(coalesce(nullif(new.snapshot->'reference_versions','null'::jsonb),'[]'::jsonb)::text,'UTF8')),'hex'));
 end if;
 return new;
end $$;
revoke all on function elite_private.tc_compact_gantt_snapshot() from public,anon,authenticated;
create trigger tc_compact_gantt_snapshot before insert on public.elite_plan_versions for each row execute function elite_private.tc_compact_gantt_snapshot();
commit;
