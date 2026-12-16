import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

// Safe on Cloudflare Workers: there is no .env file and dotenv's fs lookup
// would surface an ENOENT. The Worker runtime populates process.env itself when
// nodejs_compat_populate_process_env is enabled, so a silent no-op is correct.
try {
  dotenv.config();
} catch {
  // ignore — .env is a Node-only convenience.

}

// ---------------------------------------------------------------------------
// Config — all env vars are optional. The server runs with sensible defaults.
// Presence of SUPABASE_URL + SUPABASE_SERVICE_KEY switches the data layer into
// Supabase mode; otherwise an in-memory store is used (dev/test).
// ---------------------------------------------------------------------------

function envValue(key: string): string {
  return process.env[key]?.trim() || '';
}

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY);
}

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',

  corsOrigin: envValue('CORS_ORIGIN'),
  appOrigin: envValue('APP_ORIGIN'),
  apiOrigin: envValue('API_ORIGIN'),
  cookieDomain: envValue('COOKIE_DOMAIN'),
  cronSecret: envValue('CRON_SECRET'),

  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  supabase: {
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
    serviceKey: process.env.SUPABASE_SERVICE_KEY || '',
    configured: isSupabaseConfigured(),
  },

  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    fromEmail: process.env.RESEND_FROM_EMAIL || 'TradePro CRM <onboarding@resend.dev>',
    replyTo: process.env.RESEND_REPLY_TO || '',
    webhookSecret: process.env.RESEND_WEBHOOK_SECRET || '',
    configured: Boolean(process.env.RESEND_API_KEY),
  },

  // ReviewFlow integration (merged deploy). In this repository ReviewFlow's
  // edge functions live on the SAME Supabase project as the CRM, so
  // REVIEWFLOW_URL is typically identical to SUPABASE_URL. REVIEWFLOW_SECRET
  // must match the INTEGRATION_SECRET set on the edge functions; the
  // INTEGRATION_SECRET env is accepted as an alias.
  reviewflow: {
    // The Supabase project URL — edge functions live under /functions/v1.
    url: process.env.REVIEWFLOW_URL || process.env.REVIEWFLOW_SUPABASE_URL || process.env.SUPABASE_URL || '',
    secret: process.env.REVIEWFLOW_SECRET || process.env.INTEGRATION_SECRET || '',
    // Feature flag — outbound notifications only fire when a URL + secret are set.
    enabled: Boolean((process.env.REVIEWFLOW_URL || process.env.REVIEWFLOW_SUPABASE_URL || process.env.SUPABASE_URL) && (process.env.REVIEWFLOW_SECRET || process.env.INTEGRATION_SECRET)),
    // Send review email automatically when a CRM project is completed.
    autoSend: bool(process.env.REVIEWFLOW_AUTO_SEND, true),
  },

  // Invoicing (quotes & invoices) integration (merged deploy). Like ReviewFlow
  // the Invoicing edge functions live on the SAME Supabase project, so
  // INVOICING_URL is typically identical to SUPABASE_URL. INVOICING_SECRET is
  // forwarded as x-integration-secret to the edge functions (which compare it
  // against INTEGRATION_SECRET — the two are independent products, each with
  // its own secret); SV_API_KEY is forwarded as x-api-key for the pdf/view/
  // download share endpoints.
  invoicing: {
    url: process.env.INVOICING_URL || process.env.INVOICING_SUPABASE_URL || process.env.SUPABASE_URL || '',
    secret: process.env.INVOICING_SECRET || process.env.INTEGRATION_SECRET || '',
    // Second factor for "active" true share endpoints (pdf/view/download).
    svApiKey: process.env.SV_API_KEY || process.env.SV_API_KEY_ALT || '',
    // Feature flag — the combined dashboard routes 404 when not configured
    // (same behaviour as the Reviews tab), so a pure-CRM deploy is unaffected.
    enabled: Boolean(process.env.INVOICING_URL && (process.env.INVOICING_SECRET || process.env.INTEGRATION_SECRET)),
  },
};

export function loadSecretsHelpText(): string {
  return [
    'Create a .env file in /server with:',
    '  SUPABASE_URL=https://your-project.supabase.co',
    '  SUPABASE_ANON_KEY=...',
    '  SUPABASE_SERVICE_KEY=...',
    '  RESEND_API_KEY=re_...',
    '  RESEND_FROM_EMAIL=Acme Plumbing <hello@yourdomain.com>',
    '  RESEND_REPLY_TO=sales@yourdomain.com',
    '',
    'Without SUPABASE_* the API falls back to an in-memory store so you can still develop locally.',
    'Without RESEND_API_KEY emails are logged to the console.',
  ].join('\n');
}

export function ensureDataDir(): void {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), '.data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/** Production must fail closed rather than boot with development credentials. */
export function productionConfigErrors(): string[] {
  if (!config.isProduction) return [];
  const required = [
    'JWT_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY',
    'SUPABASE_ANON_KEY', 'CORS_ORIGIN', 'APP_ORIGIN', 'API_ORIGIN', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL',
    'CRON_SECRET', 'COOKIE_DOMAIN',
  ];
  const missing = required.filter((key) => !envValue(key));
  const errors = missing.map((key) => `Missing required environment variable: ${key}`);
  // The merged deployment uses product-specific integration secrets. Accept
  // those aliases instead of requiring a redundant generic binding as well.
  const integrationSecret = envValue('INTEGRATION_SECRET') || envValue('REVIEWFLOW_SECRET') || envValue('INVOICING_SECRET');
  if (!integrationSecret) errors.push('Missing required integration secret: set INTEGRATION_SECRET or a product-specific integration secret');
  if (envValue('ALLOW_BEARER_AUTH') === 'true') errors.push('ALLOW_BEARER_AUTH must be false in production');
  if (integrationSecret.length < 32) errors.push('INTEGRATION_SECRET must be at least 32 characters');
  if (envValue('CRON_SECRET').length < 32) errors.push('CRON_SECRET must be at least 32 characters');
  if (envValue('INVOICING_URL') && envValue('INVOICING_SECRET').length < 32) errors.push('INVOICING_SECRET must be at least 32 characters when Invoicing is enabled');
  if (envValue('INVOICING_URL') && envValue('SV_API_KEY').length < 32) errors.push('SV_API_KEY must be at least 32 characters when Invoicing is enabled');
  if (!envValue('RESEND_WEBHOOK_SECRET').startsWith('whsec_')) errors.push('RESEND_WEBHOOK_SECRET must be a Resend Svix signing secret');
  const secret = envValue('JWT_SECRET');
  if (secret.length < 32 || secret === 'dev-secret-change-me-in-production') {
    errors.push('JWT_SECRET must be at least 32 characters and not a development default');
  }
  const origin = envValue('CORS_ORIGIN');
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' || parsed.origin !== origin || origin === '*') {
      errors.push('CORS_ORIGIN must be one exact HTTPS origin');
    }
  } catch {
    errors.push('CORS_ORIGIN must be one exact HTTPS origin');
  }
  const appOrigin = envValue('APP_ORIGIN');
  if (origin !== appOrigin) errors.push('CORS_ORIGIN must match APP_ORIGIN');
  const apiOrigin = envValue('API_ORIGIN');
  const cookieDomain = envValue('COOKIE_DOMAIN');
  try { const parsed = new URL(appOrigin); if (parsed.protocol !== 'https:' || parsed.origin !== appOrigin) errors.push('APP_ORIGIN must be one exact HTTPS origin'); } catch { errors.push('APP_ORIGIN must be one exact HTTPS origin'); }
  try { const api = new URL(apiOrigin); const app = new URL(appOrigin); const cookieHost = cookieDomain.startsWith('.') ? cookieDomain.slice(1) : cookieDomain; const covered = (host: string) => Boolean(cookieHost) && (host === cookieHost || host.endsWith('.' + cookieHost)); if (api.protocol !== 'https:' || api.origin !== apiOrigin || !covered(app.hostname) || !covered(api.hostname)) errors.push('APP_ORIGIN and API_ORIGIN must be HTTPS hosts covered by COOKIE_DOMAIN'); } catch { errors.push('API_ORIGIN must be one exact HTTPS origin'); }
  if (envValue('RESEND_FROM_EMAIL').toLowerCase().includes('@resend.dev')) errors.push('RESEND_FROM_EMAIL must use your verified sending domain');
  if (envValue('RESEND_API_KEY') && !envValue('RESEND_WEBHOOK_SECRET')) {
    errors.push('RESEND_WEBHOOK_SECRET is required when Resend is enabled');
  }
  return errors;
}
