create function enforce_proof_upload_intent_immutability()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.tenant_id is distinct from new.tenant_id
    or old.auction_id is distinct from new.auction_id
    or old.auction_registration_id is distinct from new.auction_registration_id
    or old.bidder_profile_id is distinct from new.bidder_profile_id
    or old.proof_upload_reference is distinct from new.proof_upload_reference
    or old.s3_bucket is distinct from new.s3_bucket
    or old.s3_object_key is distinct from new.s3_object_key
    or old.original_filename is distinct from new.original_filename
    or old.mime_type is distinct from new.mime_type
    or old.file_size_bytes is distinct from new.file_size_bytes
    or old.checksum_sha256 is distinct from new.checksum_sha256
    or old.expires_at is distinct from new.expires_at
    or old.created_at is distinct from new.created_at then
    raise exception 'proof upload intent fields are immutable'
      using errcode = '23514';
  end if;

  if old.status <> 'pending_upload' then
    raise exception 'completed or expired proof upload intents cannot change'
      using errcode = '23514';
  end if;

  if new.status = 'pending_upload'
    and (new.proof_upload_id is not null or new.completed_at is not null) then
    raise exception 'pending proof upload intent has completion state'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger proof_upload_intents_immutable_fields
  before update on proof_upload_intents
  for each row
  execute function enforce_proof_upload_intent_immutability();

revoke all on function enforce_proof_upload_intent_immutability() from public;
