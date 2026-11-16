set role auctionpro_system_functions;

grant execute on function queue_email_outbox(uuid, uuid, uuid, uuid, uuid, citext, text, jsonb, text)
  to auctionpro_migrator;

reset role;
