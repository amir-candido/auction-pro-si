-- Migration 055 is already applied in development. Correct the JSON/text operator precedence
-- without changing its migration checksum.
do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('place_bid(uuid, uuid, uuid, numeric, text, text, jsonb)'::regprocedure)
    into v_definition;
  v_definition := replace(v_definition, '''bid:'' || v_result->>''bidId''', '''bid:'' || (v_result->>''bidId'')');
  v_definition := replace(v_definition, '''close-extension:'' || v_result->>''bidId''', '''close-extension:'' || (v_result->>''bidId'')');
  execute v_definition;

  select pg_get_functiondef('close_lot(uuid, uuid, text)'::regprocedure) into v_definition;
  v_definition := replace(v_definition, '''lot-final:'' || p_lot_id::text || '':'' || v_result->>''status''', '''lot-final:'' || p_lot_id::text || '':'' || (v_result->>''status'')');
  execute v_definition;
end;
$$;
