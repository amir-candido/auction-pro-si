set role auctionpro_system_functions;
revoke all on function close_due_lots(integer, text) from public;
grant execute on function close_due_lots(integer, text) to auctionpro_worker;
reset role;
