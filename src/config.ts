import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

// ── Branding ──────────────────────────────────────────────────────────────────

/** Company name shown to customers. Falls back to neutral wording when unset. */
export const BRAND_NAME = process.env.BRAND_NAME?.trim() || '';
export const BRAND_LABEL = BRAND_NAME || 'your energy provider';

/** Public website of the provider, e.g. https://example.com */
export const BRAND_WEBSITE = process.env.BRAND_WEBSITE?.trim().replace(/\/$/, '') || '';

/** Optional one-paragraph company description injected into the new-customer prompt. */
export const BRAND_ABOUT = process.env.BRAND_ABOUT?.trim() || '';

/** Optional sentence about support availability, e.g. "Customer care is available 24/7." */
export const SUPPORT_NOTE = process.env.SUPPORT_NOTE?.trim() || '';

/** Base URL of the JSON content CDN used by the fetch_webpage tool. */
export const CONTENT_CDN_BASE = process.env.CONTENT_CDN_BASE?.trim().replace(/\/$/, '') || '';

// ── Knowledge sources ─────────────────────────────────────────────────────────

export interface KnowledgeSource {
  /** Topics/keywords this source covers. */
  topic: string;
  /** Path appended to CONTENT_CDN_BASE, or null if the page has no CDN content. */
  cdnPath: string | null;
  /** Label for the customer-facing link. */
  linkLabel: string;
  /** Customer-facing URL (absolute, or relative to BRAND_WEBSITE). */
  linkUrl: string;
  /** Broadest source; fetched when another source did not contain the answer. */
  fallback?: boolean;
  /** Contact page; used when the assistant cannot answer. */
  contact?: boolean;
}

function resolveUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${BRAND_WEBSITE}${url.startsWith('/') ? '' : '/'}${url}`;
}

/**
 * Loaded from KNOWLEDGE_SOURCES_JSON (inline JSON, handy on hosted platforms)
 * or from KNOWLEDGE_SOURCES_FILE (default: config/knowledge-sources.json).
 */
function loadKnowledgeSources(): KnowledgeSource[] {
  let raw = process.env.KNOWLEDGE_SOURCES_JSON?.trim();
  if (!raw) {
    const file = path.resolve(process.env.KNOWLEDGE_SOURCES_FILE || 'config/knowledge-sources.json');
    if (!existsSync(file)) {
      console.warn('[config] No knowledge sources configured; topic lookup disabled.');
      return [];
    }
    raw = readFileSync(file, 'utf8');
  }
  const parsed = JSON.parse(raw) as KnowledgeSource[];
  return parsed.map((s) => ({ ...s, linkUrl: resolveUrl(s.linkUrl) }));
}

export const KNOWLEDGE_SOURCES = loadKnowledgeSources();

// ── Account API ───────────────────────────────────────────────────────────────

export const ACCOUNT_API = {
  lookupUrl: process.env.ACCOUNT_API_LOOKUP_URL || '',
  summaryUrl: process.env.ACCOUNT_API_SUMMARY_URL || '',
  providersByZipUrl: process.env.ACCOUNT_API_PROVIDERS_BY_ZIP_URL || '',
  plansByProviderUrl: process.env.ACCOUNT_API_PLANS_BY_PROVIDER_URL || '',
  keyHeader: process.env.ACCOUNT_API_KEY_HEADER || 'x-api-key',
  key: process.env.ACCOUNT_API_KEY || '',
};

/** Hostnames the fetch_webpage tool may request. */
export function allowedFetchHosts(): string[] {
  return [BRAND_WEBSITE, CONTENT_CDN_BASE]
    .filter(Boolean)
    .map((u) => new URL(u).hostname.replace(/^www\./, ''));
}
