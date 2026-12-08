import type { PublishAuctionRequest, SaveAuctionRequest } from '../../../../contracts/publication.ts';

const fields = [
  'title',
  'startsAt',
  'timeZone',
  'terms',
  'buyerPremiumPercent',
  'depositRequired',
  'depositAmountCents',
] as const;

function invalid(): never {
  const error = new Error('Invalid publication request') as Error & { code: string };
  error.code = '22023';
  throw error;
}

function objectWithKeys(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const object = value as Record<string, unknown>;
  if (Object.keys(object).length !== keys.length || keys.some((key) => !Object.hasOwn(object, key)))
    return invalid();
  return object;
}

function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2147483647)
    return invalid();
  return value;
}

export function parseSave(value: unknown): SaveAuctionRequest {
  const body = objectWithKeys(value, ['version', ...fields]);
  for (const field of fields) {
    const item = body[field];
    if (item !== null && typeof item !== (field === 'depositRequired' ? 'boolean' : 'string'))
      return invalid();
  }
  if (
    typeof body.startsAt === 'string' &&
    body.startsAt !== '' &&
    !/(Z|[+-][0-9]{2}:[0-9]{2})$/.test(body.startsAt)
  )
    return invalid();
  if (
    typeof body.buyerPremiumPercent === 'string' &&
    body.buyerPremiumPercent !== '' &&
    !/^[0-9]+(\.[0-9]{1,4})?$/.test(body.buyerPremiumPercent)
  )
    return invalid();
  if (
    typeof body.depositAmountCents === 'string' &&
    body.depositAmountCents !== '' &&
    (!/^-?[0-9]+$/.test(body.depositAmountCents) ||
      BigInt(body.depositAmountCents) < -9223372036854775808n ||
      BigInt(body.depositAmountCents) > 9223372036854775807n)
  )
    return invalid();
  const nullable = (field: Exclude<(typeof fields)[number], 'depositRequired'>) =>
    body[field] === '' ? null : (body[field] as string | null);
  return {
    version: version(body.version),
    title: nullable('title'),
    startsAt: nullable('startsAt'),
    timeZone: nullable('timeZone'),
    terms: nullable('terms'),
    buyerPremiumPercent: nullable('buyerPremiumPercent'),
    depositRequired: body.depositRequired as boolean | null,
    depositAmountCents: nullable('depositAmountCents'),
  };
}

export function parsePublish(value: unknown): PublishAuctionRequest {
  const body = objectWithKeys(value, ['version']);
  return { version: version(body.version) };
}
