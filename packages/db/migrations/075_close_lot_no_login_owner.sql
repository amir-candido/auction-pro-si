-- The inner close function runs with the wrapper's effective privileges. The existing
-- system function role already owns close_due_lots and holds the close policies and grants.
alter function close_lot(uuid, uuid, text) owner to auctionpro_system_functions;

-- The former owner could already execute it; retain that capability for existing callers.
set role auctionpro_system_functions;
grant execute on function close_lot(uuid, uuid, text) to auctionpro_migrator;
reset role;
