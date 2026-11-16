const validActorTypes = new Set([
  'bidder',
  'staff_user',
  'support_operator',
  'system',
  'system_worker',
]);

function requireNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${fieldName} is required`);
  }

  return value;
}

async function setLocalTenantContext(client, context) {
  const tenantId = requireNonEmptyString(context.tenantId, 'tenantId');
  const actorType = requireNonEmptyString(context.actorType, 'actorType');
  const requestId = requireNonEmptyString(context.requestId, 'requestId');
  const actorUserId = context.actorUserId ?? '';

  if (!validActorTypes.has(actorType)) {
    throw new Error(`Unsupported actorType: ${actorType}`);
  }

  if (typeof actorUserId !== 'string') {
    throw new Error('actorUserId must be a string when provided');
  }

  await client.query(
    `
    select
      set_config('app.current_tenant_id', $1, true),
      set_config('app.current_actor_type', $2, true),
      set_config('app.current_actor_user_id', $3, true),
      set_config('app.current_request_id', $4, true)
    `,
    [tenantId, actorType, actorUserId, requestId],
  );
}

module.exports = { setLocalTenantContext };
