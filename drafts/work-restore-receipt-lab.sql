-- Local lab. Atomic verification record; no public endpoint or EXECUTE grant.
begin;
create table elite_private.tc_lab_work_restore_results (
 owner_id uuid not null,work_id uuid not null,digest text not null,
 source_sha256 text not null,session_ref text not null,review_ref text not null,
 records integer not null check(records>0),
 created_at timestamptz not null default now(),
 check(digest~'^[a-f0-9]{64}$' and source_sha256~'^[a-f0-9]{64}$'),
 primary key(owner_id,work_id,digest)
);
revoke all on elite_private.tc_lab_work_restore_results from public,anon,authenticated;
create function elite_private.tc_work_restore_receipt_lab(target_work uuid,target_digest text,session_key text,review_key text)
returns jsonb language sql stable security invoker set search_path='' as $lab$
 select jsonb_build_object('protocol','tc-one-work-qalab-v1','state','committed','owner_id',owner_id,
 'work_id',work_id,'digest',digest,'source_sha256',source_sha256,'session_ref',session_ref,'review_ref',review_ref,'records',records)
 from elite_private.tc_lab_work_restore_results
 where owner_id=(select auth.uid()) and work_id=target_work and digest=target_digest
  and session_ref=session_key and review_ref=review_key
$lab$;
revoke all on function elite_private.tc_work_restore_receipt_lab(uuid,text,text,text) from public,anon,authenticated;

-- The fixture's transport authenticates the session and checks the reviewed
-- digest before this private step. This function is not itself an RPC.
create function elite_private.tc_commit_work_restore_lab(raw_body text,target_digest text,target_work uuid,
 session_key text,review_key text,expected_companies jsonb,expected_calendar jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare uid uuid:=auth.uid(); payload jsonb; out jsonb; n integer;
begin
 if uid is null or target_work is null or raw_body is null or octet_length(raw_body)>5242880
  or nullif(session_key,'') is null or nullif(review_key,'') is null or length(session_key)>180 or length(review_key)>180
  or encode(sha256(convert_to(raw_body,'UTF8')),'hex') is distinct from target_digest then
  raise exception 'La confirmación no corresponde al expediente.';
 end if;
 payload:=raw_body::jsonb;
 if jsonb_typeof(payload) is distinct from 'object' or payload->>'protocol' is distinct from 'tc-one-work-qalab-v1' or
    payload->>'owner_id' is distinct from uid::text or payload->>'work_id' is distinct from target_work::text or
    (payload->>'source_sha256'~'^[a-f0-9]{64}$') is distinct from true then
  raise exception 'El expediente no corresponde a esta obra.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 out:=elite_private.tc_work_restore_receipt_lab(target_work,target_digest,session_key,review_key);
 if out is not null then return out;end if;
 n:=elite_private.tc_recover_work_transaction_lab(target_work,payload->'tables',expected_companies,expected_calendar);
 insert into elite_private.tc_lab_work_restore_results(owner_id,work_id,digest,source_sha256,session_ref,review_ref,records)
 values(uid,target_work,target_digest,payload->>'source_sha256',session_key,review_key,n);
 return elite_private.tc_work_restore_receipt_lab(target_work,target_digest,session_key,review_key);
end
$lab$;
revoke all on function elite_private.tc_commit_work_restore_lab(text,text,uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
commit;
