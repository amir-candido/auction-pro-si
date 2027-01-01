import express from 'express';
import { authenticate } from '../auth/authenticate.ts';
import { withIdentity } from '../db/identity-transaction.ts';
import type { JWTVerifyGetKey } from 'jose';
import type { Pool } from 'pg';

type SettingsRoutesConfig = { staffPool: Pool; issuer: string; clientId: string; getKey: JWTVerifyGetKey };

const fields = [
  'businessName',
  'tagline',
  'legalName',
  'email',
  'phone',
  'website',
  'address',
  'pickup',
  'timezone',
  'currency',
  'defaultBuyerPremiumPercent',
  'defaultTerms',
  'defaultDepositRequired',
  'defaultDepositAmountCents',
  'defaultBidIncrementCents',
  'defaultSoftCloseWindowSeconds',
  'defaultSoftCloseDurationSeconds',
  'defaultSoftCloseCap',
  'defaultClosingType',
  'defaultCollectionLocation',
  'registrationInstructions',
  'siteHeaderColor',
  'siteAccentColor',
  'siteBackgroundColor',
  'siteAnnouncement',
  'catalogueSort',
  'homeHeading',
  'homeIntro',
  'heroImage',
  'heroAlt',
  'about',
  'footerMessage',
  'helpUrl',
  'termsUrl',
  'privacyUrl',
  'instagramUrl',
  'facebookUrl',
] as const;

export function settingsRoutes(config: SettingsRoutesConfig) {
  const router = express.Router();
  router.use('/staff/settings', express.json({ limit: '4mb' }), authenticate(config));
  router.all('/staff/settings', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'PUT') {
      res.sendStatus(405);
      return;
    }
    if (req.method === 'PUT') {
      const body: unknown = req.body;
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).length !== fields.length ||
        fields.some((key) => typeof (body as Record<string, unknown>)[key] !== 'string')
      ) {
        res.status(400).json({ error: 'Settings are out of date. Reload the page and try again.' });
        return;
      }
      const data = body as Record<string, string>;
      const error = !data.businessName.trim()
        ? 'Enter an auctioneer name.'
        : !validCurrency(data.currency)
          ? 'Select a supported currency.'
          : !validWebsiteSettings(data)
            ? 'Check the bidder website settings.'
            : !validDefaults(data)
              ? 'Check the auction and soft-close defaults.'
              : data.email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)
                ? 'Enter a valid public email address.'
                : data.website !== '' && !/^https?:\/\/[^\s]+$/i.test(data.website)
                  ? 'Enter a website address starting with http:// or https://.'
                  : '';
      if (error) {
        res.status(400).json({ error });
        return;
      }
    }
    try {
      const result = await withIdentity(
        config.staffPool,
        { provider: 'cognito', pool: config.issuer, subject: res.locals.subject },
        'write',
        async (client) => {
          if (req.method === 'PUT')
            await client.query('SELECT auction_app.save_auctioneer_settings($1::jsonb)', [
              JSON.stringify(req.body),
            ]);
          return (await client.query('SELECT auction_app.read_auctioneer_settings() AS settings'))
            .rows[0].settings;
        },
      );
      res.json(result);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '42501') {
        res.sendStatus(403);
        return;
      }
      if (code?.startsWith('22')) {
        res.status(400).json({ error: 'Check the time zone and settings values.' });
        return;
      }
      console.error(JSON.stringify({ event: 'settings_operation_failed' }));
      res.sendStatus(503);
    }
  });
  return router;
}

function validDefaults(data: Record<string, string>): boolean {
  const positive = (value: string) =>
    value === '' || (/^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value)));
  const premium = data.defaultBuyerPremiumPercent;
  const window = data.defaultSoftCloseWindowSeconds;
  const duration = data.defaultSoftCloseDurationSeconds;
  return (
    ['hard', 'soft'].includes(data.defaultClosingType) &&
    (premium === '' || (/^\d+(\.\d{1,4})?$/.test(premium) && Number(premium) <= 100)) &&
    ['', 'yes', 'no'].includes(data.defaultDepositRequired) &&
    positive(data.defaultDepositAmountCents) &&
    (data.defaultDepositRequired === 'yes'
      ? data.defaultDepositAmountCents !== ''
      : data.defaultDepositAmountCents === '') &&
    positive(data.defaultBidIncrementCents) &&
    positive(window) &&
    positive(duration) &&
    positive(data.defaultSoftCloseCap) &&
    ((window === '' && duration === '' && data.defaultSoftCloseCap === '') ||
      (window !== '' && duration !== '' && Number(duration) >= Number(window)))
  );
}

function validCurrency(currency: string): boolean {
  return (
    Intl.supportedValuesOf('currency').includes(currency) &&
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits === 2
  );
}

function validWebsiteSettings(data: Record<string, string>): boolean {
  const colors = [data.siteHeaderColor, data.siteAccentColor, data.siteBackgroundColor];
  const urls = [data.helpUrl, data.termsUrl, data.privacyUrl, data.instagramUrl, data.facebookUrl];
  return (
    colors.every((value) => /^#[0-9a-f]{6}$/i.test(value)) &&
    urls.every((value) => value === '' || /^https?:\/\/[^\s]+$/i.test(value)) &&
    ['lot_number', 'closing', 'title'].includes(data.catalogueSort) &&
    validHeroImage(data.heroImage) &&
    (!data.heroImage || !!data.heroAlt.trim())
  );
}

function validHeroImage(value: string): boolean {
  if (!value) return true;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > 2 * 1024 * 1024 || bytes.toString('base64') !== match[2]) return false;
  if (match[1] === 'png')
    return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (match[1] === 'jpeg') return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  return (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}
