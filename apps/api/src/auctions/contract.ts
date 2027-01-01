import type {
  PublishAuctionRequest,
  SaveAuctionRequest,
} from '../../../../contracts/auctions.ts';
import { DESCRIPTION_PREFIX, parseRichDescription } from '../../../../contracts/auction-description.ts';

const fields = [
  'description',
  'closesAt',
  'collectionLocation',
  'collectionInstructions',
  'title',
  'startsAt',
  'timeZone',
  'terms',
  'buyerPremiumPercent',
  'depositRequired',
  'depositAmountCents',
  'defaultOpeningBidCents',
  'defaultBidIncrementCents',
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

export function parseSave(value: unknown, allowCurrency = false): SaveAuctionRequest & { currency?: string } {
  const closeFields = ['softCloseWindowSeconds', 'softCloseDurationSeconds', 'softCloseCap'] as const;
  const modeFields = ['closingType', 'closingScope'] as const;
  const hasModeFields = !!value && typeof value === 'object' && modeFields.some((key) => Object.hasOwn(value, key));
  const hasCloseFields = !!value && typeof value === 'object' && closeFields.some((key) => Object.hasOwn(value, key));
  const hasCurrency = !!value && typeof value === 'object' && Object.hasOwn(value, 'currency');
  const body = objectWithKeys(value, ['version', 'sellerId', ...fields, ...(hasCloseFields ? closeFields : []), ...(hasModeFields ? modeFields : []), ...(hasCurrency && allowCurrency ? ['currency'] : [])]);
  if (hasCurrency && (typeof body.currency !== 'string' || !Intl.supportedValuesOf('currency').includes(body.currency) || new Intl.NumberFormat('en', { style: 'currency', currency: body.currency }).resolvedOptions().maximumFractionDigits !== 2)) return invalid();
  if (hasModeFields && (!hasCloseFields || ![null, 'hard', 'soft'].includes(body.closingType as string | null) || ![null, 'auction', 'lot'].includes(body.closingScope as string | null) || (body.closingType === 'soft' ? !body.closingScope : body.closingScope !== null) || (body.closingType === 'hard' && closeFields.some(key => body[key])))) return invalid();
  if (hasCloseFields) {
    for (const key of closeFields) {
      const item = body[key];
      if (item !== null && (typeof item !== 'string' || (item !== '' && !/^[1-9][0-9]*$/.test(item)))) return invalid();
    }
    const window = body.softCloseWindowSeconds || null;
    const duration = body.softCloseDurationSeconds || null;
    const cap = body.softCloseCap || null;
    if ((!window) !== (!duration) || (!window && cap) ||
        (typeof window === 'string' && typeof duration === 'string' && BigInt(duration) < BigInt(window))) return invalid();
  }
  if (body.sellerId !== null && (typeof body.sellerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.sellerId))) return invalid();
  for (const field of fields) {
    const item = body[field];
    if (item !== null && typeof item !== (field === 'depositRequired' ? 'boolean' : 'string'))
      return invalid();
  }
  if (typeof body.description === 'string' && body.description.startsWith(DESCRIPTION_PREFIX) && !parseRichDescription(body.description)) return invalid();
  if (
    [body.startsAt, body.closesAt].some(
      (value) =>
        typeof value === 'string' && value !== '' && !/(Z|[+-][0-9]{2}:[0-9]{2})$/.test(value),
    )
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
  for (const [value, positive] of [[body.defaultOpeningBidCents, false], [body.defaultBidIncrementCents, true]] as const) {
    if (value !== null && value !== '' && (typeof value !== 'string' ||
      !/^(0|[1-9][0-9]*)$/.test(value) || value.length > 19 ||
      BigInt(value) > 9223372036854775807n || (positive && BigInt(value) === 0n))) return invalid();
  }
  if ((body.defaultOpeningBidCents === null || body.defaultOpeningBidCents === '') !==
      (body.defaultBidIncrementCents === null || body.defaultBidIncrementCents === '')) return invalid();
  const nullable = (field: Exclude<(typeof fields)[number], 'depositRequired'>) =>
    body[field] === '' ? null : (body[field] as string | null);
  return {
    ...(hasCurrency ? { currency: body.currency as string } : {}),
    ...(hasModeFields ? { closingType: body.closingType as 'hard' | 'soft' | null, closingScope: body.closingScope as 'auction' | 'lot' | null } : {}),
    ...(hasCloseFields ? {
      softCloseWindowSeconds: (body.softCloseWindowSeconds || null) as string | null,
      softCloseDurationSeconds: (body.softCloseDurationSeconds || null) as string | null,
      softCloseCap: (body.softCloseCap || null) as string | null,
    } : {}),
    sellerId: body.sellerId as string | null,
    version: version(body.version),
    description: nullable('description'),
    closesAt: nullable('closesAt'),
    collectionLocation: nullable('collectionLocation'),
    collectionInstructions: nullable('collectionInstructions'),
    title: nullable('title'),
    startsAt: nullable('startsAt'),
    timeZone: nullable('timeZone'),
    terms: nullable('terms'),
    buyerPremiumPercent: nullable('buyerPremiumPercent'),
    depositRequired: body.depositRequired as boolean | null,
    depositAmountCents: nullable('depositAmountCents'),
    defaultOpeningBidCents: nullable('defaultOpeningBidCents'),
    defaultBidIncrementCents: nullable('defaultBidIncrementCents'),
  };
}

export function parsePublish(value: unknown): PublishAuctionRequest {
  const body = objectWithKeys(value, ['version']);
  return { version: version(body.version) };
}
