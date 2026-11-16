-- Slice 25: correct zero padding for future invoice numbers.
-- Replaces only the claimed-job function body; existing invoices remain unchanged.

-- Slice 25 Prompt 25.06: atomic invoice generation through a claimed job.
-- No caller-supplied tenant, auction, totals, lines, recipient, or outbox id
-- is trusted. The claim row is the only processing boundary.

set role auctionpro_system_functions;

create or replace function process_claimed_settlement_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job record;
  v_auction auctions%rowtype;
  v_configuration auction_settlement_configurations%rowtype;
  v_tenant_id uuid;
  v_request_id text := coalesce(nullif(btrim(p_request_id), ''), 'settlement-generation');
  v_business_year integer;
  v_winner_count integer := 0;
  v_invoice_count integer := 0;
  v_line_count integer := 0;
  v_staff_count integer := 0;
  v_existing_invoice invoices%rowtype;
  v_invoice_id uuid;
  v_invoice_number text;
  v_invoice_sequence integer;
  v_registration_id uuid;
  v_bidder_profile_id uuid;
  v_winner_email citext;
  v_recipient_email citext;
  v_status text;
  v_taxable numeric(12,2);
  v_premium numeric(12,2);
  v_tax numeric(12,2);
  v_line_total numeric(12,2);
  v_subtotal numeric(12,2);
  v_premium_total numeric(12,2);
  v_tax_total numeric(12,2);
  v_total numeric(12,2);
  v_line_number integer;
  v_dedupe_key text;
  v_audit_exists boolean;
  v_lot record;
begin
  if p_job_id is null or p_claim_token is null then
    raise exception 'settlement claim is required' using errcode = '42501';
  end if;

  -- The initial lookup is deliberately claim-bound and does not accept a
  -- tenant or auction instruction from the worker.
  select j.id, j.tenant_id, j.auction_id, j.status, j.claim_token, j.lease_expires_at,
         j.attempt_count, j.max_attempts
  into v_job
  from settlement_jobs j
  where j.id = p_job_id
    and j.status = 'processing'
    and j.claim_token = p_claim_token
    and j.lease_expires_at > now()
  for update;

  if not found then
    raise exception 'invalid or expired settlement claim' using errcode = '40001';
  end if;

  v_tenant_id := v_job.tenant_id;
  perform set_config('app.current_tenant_id', v_tenant_id::text, true);
  perform set_config('app.current_actor_type', 'system', true);
  perform set_config('app.current_actor_user_id', '', true);
  perform set_config('app.current_request_id', v_request_id, true);

  select * into v_auction
  from auctions
  where tenant_id = v_tenant_id and id = v_job.auction_id
  for update;

  if not found or v_auction.status <> 'closed' then
    raise exception 'settlement auction is not closed' using errcode = 'P0001';
  end if;

  select * into v_configuration
  from auction_settlement_configurations
  where tenant_id = v_tenant_id and auction_id = v_auction.id
  for update;

  -- Historical closed auctions without a frozen contract are never rebuilt
  -- from current tenant defaults. They are safely and visibly skipped.
  if not found or v_configuration.frozen_at is null then
    insert into audit_events (
      tenant_id, auction_id, actor_type, action, reason, metadata, request_id
    ) values (
      v_tenant_id, v_auction.id, 'system', 'settlement.generation_skipped',
      'frozen settlement configuration unavailable',
      jsonb_build_object('jobId', p_job_id, 'reason', 'UNSUPPORTED_MISSING_FROZEN_CONFIGURATION'),
      v_request_id
    );

    update settlement_jobs
    set status = 'completed', claim_token = null, lease_expires_at = null,
        completed_at = now(), updated_at = now()
    where id = p_job_id and claim_token = p_claim_token;

    return jsonb_build_object(
      'status', 'completed', 'result', 'skipped', 'reason', 'UNSUPPORTED_MISSING_FROZEN_CONFIGURATION',
      'jobId', p_job_id, 'invoiceCount', 0, 'lineCount', 0
    );
  end if;

  if v_auction.currency not in ('CAD', 'USD', 'EUR', 'GBP', 'AUD', 'NZD')
     or v_configuration.settlement_contract_version <> 1
     or v_configuration.currency_minor_unit_scale <> 2
     or v_configuration.rounding_policy <> 'per_line_half_up_2dp'
     or v_configuration.buyer_premium_rate is null
     or v_configuration.tax_rate is null
     or v_configuration.tax_base is null
     or v_configuration.invoice_approval_mode is null
     or v_configuration.payment_terms is null
     or btrim(v_configuration.payment_terms) = '' then
    raise exception 'frozen settlement configuration is incomplete' using errcode = 'P0001';
  end if;

  if v_auction.closed_at is null then
    raise exception 'closed auction has no closed_at timestamp' using errcode = 'P0001';
  end if;

  v_business_year := extract(year from (v_auction.closed_at at time zone v_auction.timezone));
  if v_business_year < 2000 or v_business_year > 9999 then
    raise exception 'auction business year is outside invoice numbering range' using errcode = '22023';
  end if;

  -- Every lot must have a persisted final outcome before any invoice is
  -- allocated. A sold lot must carry a complete, internally consistent winner.
  if exists (
    select 1 from lots
    where tenant_id = v_tenant_id and auction_id = v_auction.id
      and status not in ('sold', 'passed', 'withdrawn', 'archived')
  ) then
    raise exception 'auction contains an unfinalized lot' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from lots l
    where l.tenant_id = v_tenant_id and l.auction_id = v_auction.id and l.status = 'sold'
      and (l.final_winner_auction_registration_id is null
           or l.final_winner_bidder_profile_id is null
           or l.final_sale_amount is null
           or l.finalized_at is null)
  ) then
    raise exception 'sold lot has incomplete final outcome' using errcode = 'P0001';
  end if;
  if exists (
    select 1
    from lots l
    join auction_registrations r
      on r.tenant_id = l.tenant_id
     and r.auction_id = l.auction_id
     and r.id = l.final_winner_auction_registration_id
    join bidder_profiles b
      on b.tenant_id = l.tenant_id
     and b.id = l.final_winner_bidder_profile_id
    where l.tenant_id = v_tenant_id and l.auction_id = v_auction.id and l.status = 'sold'
      and (r.bidder_profile_id <> b.id or r.registration_status in ('rejected', 'blocked'))
  ) then
    raise exception 'sold lot winner outcome is internally inconsistent' using errcode = 'P0001';
  end if;

  select count(distinct final_winner_auction_registration_id)::integer
  into v_winner_count
  from lots
  where tenant_id = v_tenant_id and auction_id = v_auction.id and status = 'sold';

  -- The invoice loop groups sold lots by registration. Existing invoices are
  -- accepted only when their immutable line set already reconciles; a retry
  -- never allocates another number or appends duplicate lines.
  for v_lot in
    select r.id as registration_id, r.bidder_profile_id, b.email as winner_email
    from auction_registrations r
    join bidder_profiles b on b.tenant_id = r.tenant_id and b.id = r.bidder_profile_id
    where r.tenant_id = v_tenant_id
      and r.auction_id = v_auction.id
      and exists (
        select 1 from lots l
        where l.tenant_id = r.tenant_id and l.auction_id = r.auction_id
          and l.status = 'sold' and l.final_winner_auction_registration_id = r.id
      )
    order by r.id
  loop
    select * into v_existing_invoice
    from invoices
    where tenant_id = v_tenant_id and auction_registration_id = v_lot.registration_id
    for update;

    if found then
      if v_existing_invoice.auction_id <> v_auction.id then
        raise exception 'registration is linked to an invoice for another auction' using errcode = 'P0001';
      end if;
      if (select count(*) from invoice_lines where tenant_id = v_tenant_id and invoice_id = v_existing_invoice.id)
         <> (select count(*) from lots where tenant_id = v_tenant_id and auction_id = v_auction.id
             and status = 'sold' and final_winner_auction_registration_id = v_lot.registration_id) then
        raise exception 'existing invoice line set is incomplete' using errcode = 'P0001';
      end if;
      v_invoice_id := v_existing_invoice.id;
      v_invoice_count := v_invoice_count + 1;
      continue;
    end if;

    insert into invoice_number_counters (tenant_id, invoice_year, next_sequence)
    values (v_tenant_id, v_business_year, 2)
    on conflict (tenant_id, invoice_year) do update
      set next_sequence = invoice_number_counters.next_sequence + 1,
          updated_at = now()
    returning case when xmax = 0 then 1 else next_sequence - 1 end into v_invoice_sequence;
    -- For a newly inserted counter the allocated sequence is 1. For an
    -- existing counter, the update returned its prior next_sequence.
    if v_invoice_sequence is null or v_invoice_sequence < 1 then
      raise exception 'invoice number allocation failed' using errcode = 'P0001';
    end if;
    v_invoice_number := format('INV-%s-%s', v_business_year, lpad(v_invoice_sequence::text, greatest(6, length(v_invoice_sequence::text)), '0'));
    v_invoice_id := gen_random_uuid();
    v_registration_id := v_lot.registration_id;
    v_bidder_profile_id := v_lot.bidder_profile_id;
    v_winner_email := v_lot.winner_email;

    v_line_number := 0;

    -- Calculate the reconciled header before inserting the invoice. Once the
    -- invoice row exists, its financial content is immutable by design.
    select
      coalesce(sum(line.hammer_amount), 0),
      coalesce(sum(line.premium_amount), 0),
      coalesce(sum(line.tax_amount), 0)
    into v_subtotal, v_premium_total, v_tax_total
    from (
      select
        l.final_sale_amount as hammer_amount,
        round(l.final_sale_amount * v_configuration.buyer_premium_rate / 100, 2) as premium_amount,
        round(
          (case v_configuration.tax_base
            when 'hammer' then l.final_sale_amount
            when 'premium' then round(l.final_sale_amount * v_configuration.buyer_premium_rate / 100, 2)
            else l.final_sale_amount + round(l.final_sale_amount * v_configuration.buyer_premium_rate / 100, 2)
          end) * v_configuration.tax_rate / 100,
          2
        ) as tax_amount
      from lots l
      where l.tenant_id = v_tenant_id
        and l.auction_id = v_auction.id
        and l.status = 'sold'
        and l.final_winner_auction_registration_id = v_registration_id
    ) line;
    v_total := v_subtotal + v_premium_total + v_tax_total;

    insert into invoices (
      tenant_id, id, auction_id, auction_registration_id, invoice_number, invoice_year,
      invoice_sequence, currency, auction_title_snapshot, auction_timezone_snapshot,
      settlement_contract_version, currency_minor_unit_scale, buyer_premium_rate, tax_rate,
      tax_base, rounding_policy, payment_terms_snapshot, invoice_footer_snapshot,
      subtotal, buyer_premium_total, tax_total, total, status, approved_at, approval_actor_type
    ) values (
      v_tenant_id, v_invoice_id, v_auction.id, v_registration_id, v_invoice_number, v_business_year,
      v_invoice_sequence, v_auction.currency, v_auction.title, v_auction.timezone,
      v_configuration.settlement_contract_version, v_configuration.currency_minor_unit_scale,
      v_configuration.buyer_premium_rate, v_configuration.tax_rate, v_configuration.tax_base,
      v_configuration.rounding_policy, v_configuration.payment_terms, v_configuration.invoice_footer,
      v_subtotal, v_premium_total, v_tax_total, v_total,
      case when v_configuration.invoice_approval_mode = 'automatic' then 'approved' else 'draft' end,
      case when v_configuration.invoice_approval_mode = 'automatic' then now() else null end,
      case when v_configuration.invoice_approval_mode = 'automatic' then 'system' else null end
    );

    for v_lot in
      select l.*
      from lots l
      where l.tenant_id = v_tenant_id and l.auction_id = v_auction.id
        and l.status = 'sold' and l.final_winner_auction_registration_id = v_lot.registration_id
      order by l.lot_number, l.id
    loop
      v_line_number := v_line_number + 1;
      v_premium := round(v_lot.final_sale_amount * v_configuration.buyer_premium_rate / 100, 2);
      v_taxable := case v_configuration.tax_base
        when 'hammer' then v_lot.final_sale_amount
        when 'premium' then v_premium
        else v_lot.final_sale_amount + v_premium
      end;
      v_tax := round(v_taxable * v_configuration.tax_rate / 100, 2);
      v_line_total := v_lot.final_sale_amount + v_premium + v_tax;
      insert into invoice_lines (
        tenant_id, invoice_id, auction_id, lot_id, line_number, lot_number_snapshot,
        lot_title_snapshot, lot_description_snapshot, currency, hammer_amount,
        buyer_premium_rate, buyer_premium_amount, tax_rate, tax_base, taxable_amount,
        tax_amount, line_total
      ) values (
        v_tenant_id, v_invoice_id, v_auction.id, v_lot.id, v_line_number, v_lot.lot_number,
        v_lot.title, v_lot.description, v_auction.currency, v_lot.final_sale_amount,
        v_configuration.buyer_premium_rate, v_premium, v_configuration.tax_rate,
        v_configuration.tax_base, v_taxable, v_tax, v_line_total
      );
      v_line_count := v_line_count + 1;
    end loop;

    v_invoice_count := v_invoice_count + 1;

    if v_configuration.invoice_approval_mode = 'automatic' then
      v_dedupe_key := 'invoice_winner:v1:' || v_tenant_id::text || ':' || v_invoice_id::text || ':' || v_registration_id::text;
      perform queue_email_outbox(
        v_tenant_id, v_auction.id, null, v_bidder_profile_id, v_registration_id,
        v_winner_email, 'invoice_winner',
        jsonb_build_object('invoiceId', v_invoice_id, 'invoiceNumber', v_invoice_number,
                           'auctionId', v_auction.id, 'auctionTitle', v_auction.title,
                           'currency', v_auction.currency, 'total', v_total::text),
        v_dedupe_key
      );
    end if;

    insert into audit_events (
      tenant_id, auction_id, auction_registration_id, actor_type, action, after_state, metadata, request_id
    ) values (
      v_tenant_id, v_auction.id, v_registration_id, 'system',
      case when v_configuration.invoice_approval_mode = 'automatic'
           then 'invoice.automatically_approved' else 'invoice.generated' end,
      jsonb_build_object('status', case when v_configuration.invoice_approval_mode = 'automatic' then 'approved' else 'draft' end),
      jsonb_build_object('invoiceId', v_invoice_id, 'invoiceNumber', v_invoice_number,
                         'lineCount', v_line_number, 'total', v_total::text,
                         'jobId', p_job_id),
      v_request_id
    );
  end loop;

  -- One digest intent per eligible active staff recipient, deduped across
  -- retries and intentionally excluding support operators.
  if v_invoice_count > 0 then
    for v_recipient_email in
      select u.email
      from users u
      join staff_memberships sm on sm.user_id = u.id and sm.tenant_id = v_tenant_id
      where u.status = 'active' and sm.status = 'active'
        and sm.role in ('account_owner', 'auction_manager', 'finance_staff')
      order by u.email
    loop
      perform queue_email_outbox(
        v_tenant_id, v_auction.id, null, null, null, v_recipient_email,
        'settlement_staff_digest',
        jsonb_build_object('auctionId', v_auction.id, 'auctionTitle', v_auction.title,
                           'invoiceCount', v_invoice_count, 'currency', v_auction.currency),
        'settlement_staff_digest:v1:' || v_tenant_id::text || ':' || v_auction.id::text || ':' || v_recipient_email::text
      );
      v_staff_count := v_staff_count + 1;
    end loop;
  end if;

  insert into audit_events (
    tenant_id, auction_id, actor_type, action, after_state, metadata, request_id
  ) values (
    v_tenant_id, v_auction.id, 'system', 'settlement.generation_completed',
    jsonb_build_object('status', 'completed'),
    jsonb_build_object('jobId', p_job_id, 'invoiceCount', v_invoice_count,
                       'lineCount', v_line_count, 'staffDigestCount', v_staff_count),
    v_request_id
  );

  update settlement_jobs
  set status = 'completed', claim_token = null, lease_expires_at = null,
      completed_at = now(), updated_at = now()
  where id = p_job_id and claim_token = p_claim_token;

  return jsonb_build_object(
    'status', 'completed', 'jobId', p_job_id,
    'invoiceCount', v_invoice_count, 'lineCount', v_line_count,
    'winnerCount', v_winner_count, 'staffDigestCount', v_staff_count
  );
end;
$$;

revoke all on function process_claimed_settlement_job(uuid, uuid, text) from public;
grant execute on function process_claimed_settlement_job(uuid, uuid, text) to auctionpro_worker;

reset role;
