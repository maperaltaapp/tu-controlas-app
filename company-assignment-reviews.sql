-- A review records the set of linked incidents acknowledged for an assignment.
alter table public.elite_work_contractors
 add column incident_review jsonb,
 add constraint elite_work_contractors_incident_review_shape check (
  incident_review is null or
  (jsonb_typeof(incident_review)='object' and octet_length(incident_review::text)<=1024)
 );
