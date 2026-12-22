import type { Pool } from 'pg';

export async function checkBidderDatabase(pool: Pool) {
  const result = await pool.query(`SELECT current_user = 'bidder_read' AND NOT role.rolsuper
    AND NOT role.rolbypassrls
    AND NOT role.rolcreatedb AND NOT role.rolcreaterole AND NOT role.rolreplication
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members AS membership WHERE membership.member = role.oid)
    AND COUNT(rel.oid) = 3
    AND COALESCE(bool_and(rel.relrowsecurity AND rel.relforcerowsecurity
      AND rel.relowner = (SELECT oid FROM pg_catalog.pg_roles
        WHERE rolname = 'auction_owner' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
      AND NOT pg_catalog.pg_has_role(current_user, rel.relowner, 'MEMBER')), false) AS safe
    FROM pg_catalog.pg_roles AS role
    LEFT JOIN pg_catalog.pg_class AS rel ON rel.relnamespace = (
      SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'auction_app'
    ) AND rel.relname IN ('account', 'account_identity', 'registration') AND rel.relkind = 'r'
    WHERE role.rolname = current_user GROUP BY role.oid, role.rolsuper, role.rolbypassrls,
      role.rolcreatedb, role.rolcreaterole, role.rolreplication`);
  if (result.rows[0]?.safe !== true)
    throw new Error('unsafe database role or protected table configuration');
}

export async function checkAuctionDatabases(staffPool: Pool, publicPool: Pool) {
  for (const [runtimePool, expected] of [
    [staffPool, 'staff_runtime'],
    [publicPool, 'public_read'],
  ] as const) {
    const result = await runtimePool.query(
      `SELECT current_user = $1 AND NOT role.rolsuper AND NOT role.rolbypassrls
      AND NOT role.rolcreatedb AND NOT role.rolcreaterole AND NOT role.rolreplication
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members AS membership WHERE membership.member = role.oid)
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.auction', 'INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.auction', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.publication_audit', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.publication_audit', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.lot', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.lot', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.lot_audit', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.lot_audit', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.lot_photo', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.lot_photo', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.auctioneer_settings', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.auctioneer_settings', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.auctioneer_settings_audit', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.auctioneer_settings_audit', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.seller', 'INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.seller', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.seller_audit', 'SELECT,INSERT,UPDATE')
      AND NOT pg_catalog.has_table_privilege(current_user, 'auction_app.seller_audit', 'DELETE,TRUNCATE')
      AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.save_auction_details(uuid,integer,jsonb)', 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.lock_staff_actor()', 'EXECUTE')
      AND CASE WHEN $1 = 'staff_runtime' THEN
        pg_catalog.has_function_privilege(current_user, 'auction_app.create_draft()', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.create_seller(jsonb)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.edit_seller(uuid,jsonb)', 'EXECUTE')
        AND pg_catalog.has_table_privilege(current_user, 'auction_app.seller', 'SELECT')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.delete_draft(uuid,integer)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.delete_draft_with_images(uuid,integer)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.save_draft(uuid,integer,jsonb)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.read_auctioneer_settings()', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.save_auctioneer_settings(jsonb)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.publish_draft(uuid,integer)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.create_draft_lot(uuid,text,text,bigint,bigint)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.list_draft_lots(uuid)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.edit_draft_lot(uuid,uuid,integer,text,text,bigint,bigint)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.set_auction_featured_image(uuid,integer,uuid,text)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.add_draft_lot_photo(uuid,uuid,integer,uuid,text)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.list_draft_lot_photos(uuid,uuid)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.move_draft_lot_photo(uuid,uuid,integer,uuid,integer)', 'EXECUTE')
        AND pg_catalog.has_function_privilege(current_user, 'auction_app.remove_draft_lot_photo(uuid,uuid,integer,uuid)', 'EXECUTE')
      ELSE NOT pg_catalog.has_function_privilege(current_user, 'auction_app.create_draft()', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.create_seller(jsonb)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.edit_seller(uuid,jsonb)', 'EXECUTE')
        AND NOT pg_catalog.has_any_column_privilege(current_user, 'auction_app.seller', 'SELECT')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.delete_draft(uuid,integer)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.delete_draft_with_images(uuid,integer)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.save_draft(uuid,integer,jsonb)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.read_auctioneer_settings()', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.save_auctioneer_settings(jsonb)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.publish_draft(uuid,integer)', 'EXECUTE') END
      AND CASE WHEN $1 = 'public_read' THEN
        NOT pg_catalog.has_column_privilege(current_user, 'auction_app.auction', 'seller_id', 'SELECT')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.create_draft_lot(uuid,text,text,bigint,bigint)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.list_draft_lots(uuid)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.edit_draft_lot(uuid,uuid,integer,text,text,bigint,bigint)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.set_auction_featured_image(uuid,integer,uuid,text)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.add_draft_lot_photo(uuid,uuid,integer,uuid,text)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.list_draft_lot_photos(uuid,uuid)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.move_draft_lot_photo(uuid,uuid,integer,uuid,integer)', 'EXECUTE')
        AND NOT pg_catalog.has_function_privilege(current_user, 'auction_app.remove_draft_lot_photo(uuid,uuid,integer,uuid)', 'EXECUTE') ELSE true END
      AND (SELECT count(*) = 19 AND coalesce(bool_and(p.prosecdef AND p.proowner =
        (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'auction_owner')), false)
        FROM pg_catalog.pg_proc p WHERE p.oid IN ('auction_app.lock_staff_actor()'::regprocedure,
          'auction_app.create_draft()'::regprocedure, 'auction_app.save_draft(uuid,integer,jsonb)'::regprocedure,
          'auction_app.save_auction_details(uuid,integer,jsonb)'::regprocedure,
          'auction_app.create_seller(jsonb)'::regprocedure, 'auction_app.edit_seller(uuid,jsonb)'::regprocedure,
          'auction_app.delete_draft(uuid,integer)'::regprocedure,
          'auction_app.delete_draft_with_images(uuid,integer)'::regprocedure,
          'auction_app.publish_draft(uuid,integer)'::regprocedure,
          'auction_app.read_auctioneer_settings()'::regprocedure, 'auction_app.save_auctioneer_settings(jsonb)'::regprocedure,
          'auction_app.create_draft_lot(uuid,text,text,bigint,bigint)'::regprocedure,
          'auction_app.list_draft_lots(uuid)'::regprocedure,
          'auction_app.edit_draft_lot(uuid,uuid,integer,text,text,bigint,bigint)'::regprocedure,
          'auction_app.set_auction_featured_image(uuid,integer,uuid,text)'::regprocedure,
          'auction_app.add_draft_lot_photo(uuid,uuid,integer,uuid,text)'::regprocedure,
          'auction_app.list_draft_lot_photos(uuid,uuid)'::regprocedure,
          'auction_app.move_draft_lot_photo(uuid,uuid,integer,uuid,integer)'::regprocedure,
          'auction_app.remove_draft_lot_photo(uuid,uuid,integer,uuid)'::regprocedure))
      AND count(rel.oid) = 12
      AND coalesce(bool_and(rel.relrowsecurity AND rel.relforcerowsecurity
        AND rel.relowner = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'auction_owner' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
        AND NOT pg_catalog.pg_has_role(current_user, rel.relowner, 'MEMBER')), false) AS safe
      FROM pg_catalog.pg_roles role LEFT JOIN pg_catalog.pg_class rel ON rel.relnamespace =
        (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'auction_app')
        AND rel.relname IN ('account', 'account_identity', 'staff_account', 'auction', 'publication_audit', 'auctioneer_settings', 'auctioneer_settings_audit', 'lot', 'lot_audit', 'lot_photo', 'seller', 'seller_audit') AND rel.relkind = 'r'
      WHERE role.rolname = current_user GROUP BY role.oid, role.rolsuper, role.rolbypassrls,
        role.rolcreatedb, role.rolcreaterole, role.rolreplication`,
      [expected],
    );
    if (result.rows[0]?.safe !== true)
      throw new Error('unsafe publication database role or protected table configuration');
  }
}
