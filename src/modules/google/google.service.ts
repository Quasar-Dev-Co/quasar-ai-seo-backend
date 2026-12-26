import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { googleRepository } from "./google.repository.js";
import {
  accessTokenFor,
  listGoogleAccounts,
  primaryOf,
  removeAllGoogleAccounts,
  removeGoogleAccount,
  revokeAtGoogle,
  servicesOf,
  setPrimaryGoogleAccount,
  toPublic,
  upsertGoogleAccount,
  type GoogleAccountRow,
} from "./google-accounts.js";
import { GOOGLE_SCOPES, GoogleServiceError, type GoogleStatusResponse } from "./google.types.js";

export { GoogleServiceError } from "./google.types.js";

function mapSheetStatus(value?: string): "todo" | "in_progress" | "review" | "done" {
  const v = value?.toLowerCase().trim() ?? "";
  if (["done", "completed", "solved", "finished", "approved"].includes(v)) return "done";
  if (["in review", "review", "reviewing", "pending review"].includes(v)) return "review";
  if (["in progress", "progress", "working", "started", "ongoing", "pending for dev", "pending for dev"].includes(v)) return "in_progress";
  return "todo";
}

async function getSheetGridId(accessToken: string, spreadsheetId: string, sheetTabName: string): Promise<number | null> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { sheets?: Array<{ properties: { sheetId: number; title: string } }> };
  const sheet = data.sheets?.find((s) => s.properties.title === sheetTabName) ?? data.sheets?.[0];
  return sheet?.properties.sheetId ?? null;
}

async function runSheetBatchUpdate(accessToken: string, spreadsheetId: string, requests: Record<string, unknown>[]): Promise<void> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ requests }),
    },
  );
  if (!res.ok) {
    const errText = await res.text();
    // Formatting is cosmetic — don't fail the whole request if a batchUpdate call has issues
    logger.warn({ errText }, "Google Sheets formatting request had issues (non-fatal)");
  }
}

/**
 * Applies clean, professional header/body formatting to a task sheet:
 * bold white-on-navy header row, frozen header, sensible row height,
 * readable body font, and auto-sized columns. Safe to call repeatedly
 * (idempotent — does not add banding).
 */
async function formatTaskSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTabName: string,
  columnCount: number,
): Promise<void> {
  const sheetId = await getSheetGridId(accessToken, spreadsheetId, sheetTabName);
  if (sheetId === null) return;

  await runSheetBatchUpdate(accessToken, spreadsheetId, [
    // Header row styling: navy background, white bold text
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: columnCount },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.06, green: 0.11, blue: 0.24 },
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              bold: true,
              fontSize: 10,
            },
            verticalAlignment: "MIDDLE",
            horizontalAlignment: "LEFT",
            wrapStrategy: "WRAP",
          },
        },
        fields: "userEnteredFormat(backgroundColor,textFormat,verticalAlignment,horizontalAlignment,wrapStrategy)",
      },
    },
    // Freeze the header row
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: "gridProperties.frozenRowCount",
      },
    },
    // Row height for header
    {
      updateDimensionProperties: {
        range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 },
        properties: { pixelSize: 36 },
        fields: "pixelSize",
      },
    },
    // Default font for the whole sheet body
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: columnCount },
        cell: {
          userEnteredFormat: {
            textFormat: { fontSize: 10 },
            verticalAlignment: "MIDDLE",
            wrapStrategy: "WRAP",
          },
        },
        fields: "userEnteredFormat(textFormat,verticalAlignment,wrapStrategy)",
      },
    },
    // Fixed, readable column widths (wide enough that header text doesn't wrap/squish)
    ...TASK_SHEET_COLUMN_WIDTHS.slice(0, columnCount).map((pixelSize, index) => ({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: "pixelSize",
      },
    })),
  ]);
}

// Wide enough that header labels sit on a single line and body text stays readable
const TASK_SHEET_COLUMN_WIDTHS = [110, 220, 140, 140, 260, 100, 130, 220, 160, 160];

/**
 * Adds alternating row banding for readability. Only call this ONCE
 * (e.g. right after sheet creation) — calling it again on a range that
 * already has banding will fail (harmlessly logged as a warning).
 *
 * IMPORTANT: no `headerColor` is set here — Sheets treats that as a
 * special stripe on the FIRST ROW OF THE BANDED RANGE (i.e. the first
 * data row, not the sheet's actual header row), which would incorrectly
 * paint the first task row navy. Plain alternating bands only.
 */
async function addTaskSheetBanding(
  accessToken: string,
  spreadsheetId: string,
  sheetTabName: string,
  columnCount: number,
): Promise<void> {
  const sheetId = await getSheetGridId(accessToken, spreadsheetId, sheetTabName);
  if (sheetId === null) return;

  // Remove any existing (possibly mis-configured) banding on this sheet first,
  // so we can safely re-apply a corrected version — Sheets rejects addBanding
  // if a banded range already overlaps the target range.
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets(properties.sheetId,bandedRanges.bandedRangeId,bandedRanges.range.sheetId)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (metaRes.ok) {
    const meta = (await metaRes.json()) as {
      sheets?: Array<{ properties: { sheetId: number }; bandedRanges?: Array<{ bandedRangeId: number }> }>;
    };
    const sheet = meta.sheets?.find((s) => s.properties.sheetId === sheetId);
    const existingBandingIds = sheet?.bandedRanges?.map((b) => b.bandedRangeId) ?? [];
    if (existingBandingIds.length > 0) {
      await runSheetBatchUpdate(accessToken, spreadsheetId, existingBandingIds.map((bandedRangeId) => ({
        deleteBanding: { bandedRangeId },
      })));
    }
  }

  await runSheetBatchUpdate(accessToken, spreadsheetId, [
    {
      addBanding: {
        bandedRange: {
          range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: columnCount },
          rowProperties: {
            firstBandColor: { red: 1, green: 1, blue: 1 },
            secondBandColor: { red: 0.96, green: 0.97, blue: 0.99 },
          },
        },
      },
    },
  ]);
}

/** Sheets and other single-account features use the primary Google account. */
async function getValidAccessToken(_userId: string): Promise<string> {
  const primary = primaryOf(await listGoogleAccounts());
  if (!primary) {
    throw new GoogleServiceError("Google account not connected.", 404);
  }
  return accessTokenFor(primary);
}

// Which account can see each Search Console site and Analytics property,
// learned from the last listing of every account.
const OWNER_TTL_MS = 10 * 60 * 1000;
const owners = new Map<string, { accountId: string; at: number }>();
const siteOwnerKey = (siteUrl: string) => `sc:${siteUrl}`;
const propertyOwnerKey = (propertyId: string) => `ga:${propertyId}`;

function rememberOwner(key: string, accountId: string) {
  owners.set(key, { accountId, at: Date.now() });
}

/**
 * The account to use for one site or property: the one the caller named, else
 * the one known to see it, else the primary. With one account there is no choice.
 */
async function accountFor(
  kind: "site" | "property",
  id: string,
  accountId?: string,
): Promise<GoogleAccountRow> {
  const accounts = await listGoogleAccounts();
  if (accounts.length === 0) throw new GoogleServiceError("Google account not connected.", 404);
  if (accountId) {
    const named = accounts.find((a) => a.id === accountId);
    if (named) return named;
  }
  if (accounts.length === 1) return accounts[0];

  const key = kind === "site" ? siteOwnerKey(id) : propertyOwnerKey(id);
  let owner = owners.get(key);
  if (!owner || Date.now() - owner.at > OWNER_TTL_MS) {
    await (kind === "site" ? learnSiteOwners(accounts) : learnPropertyOwners(accounts));
    owner = owners.get(key);
  }
  return accounts.find((a) => a.id === owner?.accountId) ?? primaryOf(accounts)!;
}

async function tokenForSite(siteUrl: string, accountId?: string): Promise<string> {
  return accessTokenFor(await accountFor("site", siteUrl, accountId));
}

async function tokenForProperty(propertyId: string, accountId?: string): Promise<string> {
  return accessTokenFor(await accountFor("property", propertyId, accountId));
}

const PERMISSION_RANK: Record<string, number> = {
  siteOwner: 4,
  siteFullUser: 3,
  siteRestrictedUser: 2,
  siteUnverifiedUser: 1,
};

async function fetchSearchConsoleSites(accessToken: string): Promise<Array<{ siteUrl: string; permissionLevel: string }>> {
  const res = await fetch("https://www.googleapis.com/webmasters/v3/sites", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const errText = await res.text();
    logger.error({ errText }, "Search Console API failed");
    throw new GoogleServiceError("Failed to fetch Search Console sites.", 502);
  }
  const data = (await res.json()) as { siteEntry?: Array<{ siteUrl: string; permissionLevel: string }> };
  return (data.siteEntry ?? []).map((s) => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel }));
}

/**
 * Runs `load` for every account that has `scope`, in parallel. One failing
 * account is skipped so the others still show; if all fail, the first error is thrown.
 */
async function forEachAccount<T>(
  accounts: GoogleAccountRow[],
  scope: "searchConsole" | "analytics",
  load: (account: GoogleAccountRow, accessToken: string) => Promise<T[]>,
): Promise<Array<{ account: GoogleAccountRow; items: T[] }>> {
  const usable = accounts.filter((a) => servicesOf(a)[scope]);
  const results = await Promise.all(usable.map(async (account) => {
    try {
      return { account, items: await load(account, await accessTokenFor(account)) };
    } catch (error) {
      logger.warn({ error, email: account.email, scope }, "Skipping a Google account that failed to load");
      return { account, error };
    }
  }));
  const ok = results.filter((r): r is { account: GoogleAccountRow; items: T[] } => "items" in r);
  if (ok.length === 0 && results.length > 0) throw (results[0] as { error: unknown }).error;
  return ok;
}

async function learnSiteOwners(accounts: GoogleAccountRow[]): Promise<void> {
  await forEachAccount(accounts, "searchConsole", async (account, token) => {
    const sites = await fetchSearchConsoleSites(token);
    for (const site of sites) rememberOwner(siteOwnerKey(site.siteUrl), account.id);
    return sites;
  }).catch(() => undefined);
}

async function learnPropertyOwners(accounts: GoogleAccountRow[]): Promise<void> {
  await forEachAccount(accounts, "analytics", async (account, token) => {
    const ids = (await listAccountSummaries(token))
      .flatMap((summary) => (summary.propertySummaries ?? []).map((p) => p.property.replace("properties/", "")));
    for (const id of ids) rememberOwner(propertyOwnerKey(id), account.id);
    return ids;
  }).catch(() => undefined);
}

// OAuth state is signed so a callback cannot be forged to plant a stranger's
// Google account, and it expires so an old sign-in link cannot be replayed.
const STATE_MAX_AGE_MS = 30 * 60 * 1000;

function signState(payload: { userId: string; ts: number; addAccount: boolean }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", env.JWT_SECRET).update(`google-oauth:${body}`).digest("base64url");
  return `${body}.${signature}`;
}

function readState(state: string): { userId: string; ts: number; addAccount: boolean } {
  const [body, signature] = state.split(".");
  if (!body || !signature) throw new GoogleServiceError("Invalid OAuth state.", 400);
  const expected = createHmac("sha256", env.JWT_SECRET).update(`google-oauth:${body}`).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new GoogleServiceError("Invalid OAuth state.", 400);
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as { userId: string; ts: number; addAccount?: boolean };
  if (Date.now() - payload.ts > STATE_MAX_AGE_MS) {
    throw new GoogleServiceError("Google sign-in took too long. Please try again.", 400);
  }
  return { userId: payload.userId, ts: payload.ts, addAccount: payload.addAccount === true };
}

function buildAuthUrl(state: string, loginHint?: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    // Always show the account picker, so a second Google login can be added.
    prompt: "select_account consent",
    include_granted_scopes: "true",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

type AccountSummary = {
  propertySummaries?: Array<{
    property: string;
    displayName: string;
    propertyType?: string;
  }>;
};

async function listAccountSummaries(accessToken: string): Promise<AccountSummary[]> {
  const accounts: AccountSummary[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL("https://analyticsadmin.googleapis.com/v1beta/accountSummaries");
    url.searchParams.set("pageSize", "200");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Analytics Admin API failed");
      throw new GoogleServiceError("Failed to fetch Analytics properties.", 502);
    }

    const data = (await res.json()) as {
      accountSummaries?: AccountSummary[];
      nextPageToken?: string;
    };
    accounts.push(...(data.accountSummaries ?? []));
    pageToken = data.nextPageToken;
  } while (pageToken);

  return accounts;
}

async function listWebStreamUrls(accessToken: string, propertyId: string): Promise<string[]> {
  const urls: string[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL(`https://analyticsadmin.googleapis.com/v1beta/properties/${propertyId}/dataStreams`);
    url.searchParams.set("pageSize", "50");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return urls;

    const data = (await res.json()) as {
      dataStreams?: Array<{ webStreamData?: { defaultUri?: string } }>;
      nextPageToken?: string;
    };
    for (const stream of data.dataStreams ?? []) {
      const uri = stream.webStreamData?.defaultUri?.trim();
      if (uri && !urls.includes(uri)) urls.push(uri);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return urls;
}

export const googleService = {
  getAuthUrl(userId: string, options: { addAccount?: boolean; loginHint?: string } = {}): string {
    if (!env.GOOGLE_CLIENT_ID) {
      throw new GoogleServiceError(
        "GOOGLE_CLIENT_ID is not configured. Set it in your .env file.",
        500,
      );
    }

    const state = signState({ userId, ts: Date.now(), addAccount: options.addAccount === true });
    return buildAuthUrl(state, options.loginHint);
  },

  /** Saves the Google login from the OAuth callback. Connecting never removes other accounts. */
  async handleCallback(code: string, state: string): Promise<string> {
    let userId: string;
    try {
      userId = readState(state).userId;
    } catch (error) {
      if (error instanceof GoogleServiceError) throw error;
      throw new GoogleServiceError("Invalid OAuth state.", 400);
    }

    let tokenData: {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope: string;
      id_token?: string;
    };

    if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: env.GOOGLE_REDIRECT_URI,
          grant_type: "authorization_code",
        }),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        logger.error({ errText }, "Google token exchange failed");
        throw new GoogleServiceError("Token exchange failed.", 502);
      }

      tokenData = (await tokenRes.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
        scope: string;
        id_token?: string;
      };
    } else {
      // Dev mode — simulate successful token exchange
      tokenData = {
        access_token: randomBytes(32).toString("hex"),
        refresh_token: randomBytes(32).toString("hex"),
        expires_in: 3600,
        scope: GOOGLE_SCOPES.join(" "),
      };
    }

    // The Google login is identified by its email (or its stable id as a fallback).
    let googleEmail = "";
    let googleName: string | null = null;
    if (tokenData.id_token) {
      try {
        const payload = JSON.parse(
          Buffer.from(tokenData.id_token.split(".")[1], "base64url").toString(),
        ) as { email?: string; name?: string; sub?: string };
        googleEmail = payload.email ?? (payload.sub ? `google-${payload.sub}` : "");
        googleName = payload.name ?? null;
      } catch {
        // handled below
      }
    }
    if (!googleEmail) googleEmail = `google-${userId}`;

    const account = await upsertGoogleAccount({
      email: googleEmail,
      name: googleName,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token ?? "",
      tokenExpiry: new Date(Date.now() + (tokenData.expires_in ?? 3600) * 1000),
      scope: tokenData.scope,
      connectedById: userId,
    });
    owners.clear();

    logger.info({ userId, email: account.email }, "Google account connected");

    return userId;
  },

  /** One summary across every connected account, in the shape the app has always used. */
  async getStatus(_userId: string): Promise<GoogleStatusResponse> {
    const accounts = await listGoogleAccounts();
    const primary = primaryOf(accounts);

    if (!primary) {
      return {
        connected: false,
        email: null,
        services: { searchConsole: false, analytics: false, sheets: false },
        scopes: [],
        connectedAt: null,
      };
    }

    const all = accounts.map(servicesOf);
    return {
      connected: true,
      email: primary.email,
      services: {
        searchConsole: all.some((s) => s.searchConsole),
        analytics: all.some((s) => s.analytics),
        sheets: all.some((s) => s.sheets),
      },
      scopes: [...new Set(accounts.flatMap((a) => toPublic(a).scopes))],
      connectedAt: primary.connectedAt.toISOString(),
    };
  },

  async listAccounts() {
    return (await listGoogleAccounts()).map(toPublic);
  },

  async removeAccount(accountId: string): Promise<void> {
    const removed = await removeGoogleAccount(accountId);
    if (!removed) throw new GoogleServiceError("That Google account is not connected.", 404);
    owners.clear();
    await revokeAtGoogle(removed);
    logger.info({ email: removed.email }, "Google account disconnected");
  },

  async setPrimaryAccount(accountId: string): Promise<void> {
    if (!(await setPrimaryGoogleAccount(accountId))) {
      throw new GoogleServiceError("That Google account is not connected.", 404);
    }
  },

  /** Disconnects every Google account. */
  async disconnect(userId: string): Promise<void> {
    const removed = await removeAllGoogleAccounts();
    if (removed.length === 0) {
      throw new GoogleServiceError("No Google connection found.", 404);
    }
    owners.clear();
    await Promise.all(removed.map(revokeAtGoogle));
    logger.info({ userId, count: removed.length }, "All Google accounts disconnected");
  },

  /**
   * Sites from every connected account, each tagged with its account. A site
   * shared with several accounts is listed once, from the account with the
   * strongest permission.
   */
  async getSearchConsoleSites(_userId: string) {
    const accounts = await listGoogleAccounts();
    if (accounts.length === 0) throw new GoogleServiceError("Google account not connected.", 404);

    const loaded = await forEachAccount(accounts, "searchConsole", (_account, token) => fetchSearchConsoleSites(token));
    const best = new Map<string, { siteUrl: string; permissionLevel: string; accountId: string; accountEmail: string }>();
    for (const { account, items } of loaded) {
      for (const site of items) {
        const current = best.get(site.siteUrl);
        if (!current || (PERMISSION_RANK[site.permissionLevel] ?? 0) > (PERMISSION_RANK[current.permissionLevel] ?? 0)) {
          best.set(site.siteUrl, { ...site, accountId: account.id, accountEmail: account.email });
        }
      }
    }
    for (const site of best.values()) rememberOwner(siteOwnerKey(site.siteUrl), site.accountId);
    return [...best.values()].sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
  },

  async getSearchConsoleAnalytics(
    userId: string,
    siteUrl: string,
    startDate: string,
    endDate: string,
    searchType?: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const body: Record<string, unknown> = {
      startDate,
      endDate,
      dimensions: ["query"],
      // Query rows are a breakdown, not the property totals. Google omits
      // anonymized queries, so callers must not sum these for headline metrics.
      rowLimit: 1000,
    };
    if (searchType) body.type = searchType;
    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Search Console analytics API failed");
      throw new GoogleServiceError("Failed to fetch Search Console analytics.", 502);
    }

    const data = (await res.json()) as {
      rows?: Array<{
        keys: string[];
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
      }>;
    };

    return (data.rows ?? []).map((r) => ({
      query: r.keys[0] ?? "",
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
    }));
  },

  async getSearchConsoleDaily(
    userId: string,
    siteUrl: string,
    startDate: string,
    endDate: string,
    searchType?: string,
    accountId?: string,
    /** "generativeAi": only AI Overviews and AI Mode, from 2026-05-18. Its rows have no position. */
    scope?: "generativeAi",
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const body: Record<string, unknown> = {
      startDate,
      endDate,
      dimensions: ["date"],
      rowLimit: 1000,
    };
    if (scope) body.scope = scope;
    // Date rows are complete daily totals. Headline clicks, impressions, CTR,
    // and impression-weighted position must be aggregated from these, not from query rows.
    if (searchType) body.type = searchType;
    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Search Console daily API failed");
      throw new GoogleServiceError("Failed to fetch Search Console daily data.", 502);
    }

    const data = (await res.json()) as {
      rows?: Array<{
        keys: string[];
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
      }>;
    };

    return (data.rows ?? []).map((r) => ({
      date: r.keys[0] ?? "",
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
    }));
  },

  /**
   * Generic Search Console query by any dimension(s).
   * Supports: query, page, country, device, searchAppearance
   * Also supports searchType filter (web, image, video, news, discover, googleNews)
   * and dimensionFilterGroups for advanced filtering.
   */
  async getSearchConsoleByDimension(
    userId: string,
    siteUrl: string,
    startDate: string,
    endDate: string,
    options: {
      dimensions: string[];
      searchType?: string;
      filters?: Array<{
        dimension: string;
        operator: string;
        expression: string;
      }>;
      rowLimit?: number;
      /** "generativeAi": only AI Overviews and AI Mode, by page, country, device or date. */
      scope?: "generativeAi";
    },
    accountId?: string,
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const body: Record<string, unknown> = {
      startDate,
      endDate,
      dimensions: options.dimensions,
      rowLimit: options.rowLimit ?? 1000,
    };
    if (options.scope) body.scope = options.scope;

    if (options.searchType && options.searchType !== "web") {
      body.type = options.searchType;
    }

    if (options.filters && options.filters.length > 0) {
      body.dimensionFilterGroups = [
        {
          groupType: "and",
          filters: options.filters.map((f) => ({
            dimension: f.dimension,
            operator: f.operator,
            expression: f.expression,
          })),
        },
      ];
    }

    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Search Console dimension query failed");
      throw new GoogleServiceError("Failed to fetch Search Console data.", 502);
    }

    const data = (await res.json()) as {
      rows?: Array<{
        keys: string[];
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
      }>;
    };

    return (data.rows ?? []).map((r) => ({
      keys: r.keys,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
    }));
  },

  /**
   * URL Inspection — check index status of a specific URL.
   */
  async inspectUrl(
    userId: string,
    siteUrl: string,
    inspectionUrl: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const res = await fetch(
      "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inspectionUrl,
          siteUrl,
          languageCode: "en-US",
        }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "URL Inspection API failed");
      throw new GoogleServiceError("Failed to inspect URL.", 502);
    }

    const data = (await res.json()) as {
      inspectionResult?: {
        inspectionResultLink?: string;
        indexStatusResult?: {
          verdict?: string;
          coverageState?: string;
          robotsTxtState?: string;
          indexingState?: string;
          lastCrawlTime?: string;
          pageFetchState?: string;
          googleCanonical?: string;
          userCanonical?: string;
          sitemap?: string[];
          referringUrls?: string[];
          crawledAs?: string;
        };
        mobileUsabilityResult?: {
          verdict?: string;
          issues?: Array<{ issueType: string; severity: string; message: string }>;
        };
        richResultsResult?: {
          verdict?: string;
          detectedItems?: Array<{ items: Array<{ name: string; issues?: Array<unknown> }> }>;
        };
      };
    };

    return data.inspectionResult ?? null;
  },

  /**
   * List sitemaps for a Search Console property.
   */
  async getSitemaps(
    userId: string,
    siteUrl: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Sitemaps API failed");
      throw new GoogleServiceError("Failed to fetch sitemaps.", 502);
    }

    const data = (await res.json()) as {
      sitemap?: Array<{
        path: string;
        lastSubmitted?: string;
        lastDownloaded?: string;
        isPending?: boolean;
        isSitemapsIndex?: boolean;
        type?: string;
        errors?: string;
        warnings?: string;
        contents?: Array<{ type: string; submitted: string; indexed: string }>;
      }>;
    };

    return (data.sitemap ?? []).map((s) => ({
      path: s.path,
      lastSubmitted: s.lastSubmitted ?? null,
      lastDownloaded: s.lastDownloaded ?? null,
      isPending: s.isPending ?? false,
      isSitemapsIndex: s.isSitemapsIndex ?? false,
      type: s.type ?? "unknown",
      errors: s.errors ?? "0",
      warnings: s.warnings ?? "0",
      contents: s.contents ?? [],
    }));
  },

  /**
   * Submit a sitemap to Search Console.
   */
  async submitSitemap(
    userId: string,
    siteUrl: string,
    feedpath: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ path: feedpath }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Submit sitemap API failed");
      throw new GoogleServiceError("Failed to submit sitemap.", 502);
    }

    return { success: true };
  },

  /**
   * Delete a sitemap from Search Console.
   */
  async deleteSitemap(
    userId: string,
    siteUrl: string,
    feedpath: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForSite(siteUrl, accountId);
    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Delete sitemap API failed");
      throw new GoogleServiceError("Failed to delete sitemap.", 502);
    }

    return { success: true };
  },

  /** Properties from every connected account, each tagged with its account, listed once. */
  async getAnalyticsProperties(_userId: string) {
    const googleAccounts = await listGoogleAccounts();
    if (googleAccounts.length === 0) throw new GoogleServiceError("Google account not connected.", 404);

    type Property = {
      propertyId: string;
      displayName: string;
      propertyType: string;
      industryCategory: string | null;
      websiteUrls: string[];
      accountId: string;
      accountEmail: string;
    };
    const seen = new Set<string>();
    const loaded = await forEachAccount(googleAccounts, "analytics", async (account, accessToken) => {
      const summaries = await listAccountSummaries(accessToken);
      const properties: Property[] = [];
      for (const summary of summaries) {
        for (const p of summary.propertySummaries ?? []) {
          const propertyId = p.property.replace("properties/", "");
          if (seen.has(propertyId)) continue;
          seen.add(propertyId);
          properties.push({
            propertyId,
            displayName: p.displayName,
            propertyType: p.propertyType ?? "PROPERTY_TYPE_UNSPECIFIED",
            industryCategory: null,
            websiteUrls: [],
            accountId: account.id,
            accountEmail: account.email,
          });
        }
      }

      // Each web stream keeps its own URL, including www and non-www variants.
      const chunkSize = 6;
      for (let i = 0; i < properties.length; i += chunkSize) {
        const chunk = properties.slice(i, i + chunkSize);
        await Promise.all(chunk.map(async (property) => {
          property.websiteUrls = await listWebStreamUrls(accessToken, property.propertyId);
        }));
      }
      return properties;
    });

    const properties = loaded.flatMap((r) => r.items);
    for (const property of properties) rememberOwner(propertyOwnerKey(property.propertyId), property.accountId);
    properties.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return properties;
  },

  async getAnalyticsData(
    userId: string,
    propertyId: string,
    startDate: string,
    endDate: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForProperty(propertyId, accountId);
    const res = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dateRanges: [{ startDate, endDate }],
          metrics: [
            { name: "sessions" },
            { name: "totalUsers" },
            { name: "screenPageViews" },
            { name: "averageSessionDuration" },
            { name: "bounceRate" },
            { name: "engagementRate" },
          ],
          dimensions: [{ name: "date" }],
          orderBys: [{ dimension: { dimensionName: "date" } }],
          // TOTAL is the real period aggregate. Summing daily totalUsers over-counts people.
          metricAggregations: ["TOTAL"],
          limit: "10000",
        }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Analytics Data API failed");
      throw new GoogleServiceError("Failed to fetch Analytics data.", 502);
    }

    const data = (await res.json()) as {
      rows?: Array<{
        dimensionValues: Array<{ value: string }>;
        metricValues: Array<{ value: string }>;
      }>;
      totals?: Array<{
        metricValues: Array<{ value: string }>;
      }>;
    };

    const metricNames = ["sessions", "totalUsers", "pageViews", "avgSessionDuration", "bounceRate", "engagementRate"];

    const rows = (data.rows ?? [])
      .filter((r) => !String(r.dimensionValues[0]?.value ?? "").startsWith("RESERVED_"))
      .map((r) => ({
      date: r.dimensionValues[0]?.value ?? "",
      sessions: Number(r.metricValues[0]?.value ?? 0),
      users: Number(r.metricValues[1]?.value ?? 0),
      pageViews: Number(r.metricValues[2]?.value ?? 0),
      avgSessionDuration: Number(r.metricValues[3]?.value ?? 0),
      bounceRate: Number(r.metricValues[4]?.value ?? 0),
      engagementRate: Number(r.metricValues[5]?.value ?? 0),
    }));

    const totals = data.totals?.[0]?.metricValues?.map((m, i) => ({
      metric: metricNames[i],
      value: Number(m.value ?? 0),
    })) ?? [];

    if (totals.length === 0 && rows.length > 0) {
      const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
      const sessions = sum(rows.map((r) => r.sessions));
      const weighted = (pick: (row: (typeof rows)[number]) => number) =>
        sessions > 0 ? rows.reduce((total, row) => total + pick(row) * row.sessions, 0) / sessions : 0;
      totals.push(
        { metric: "sessions", value: sessions },
        { metric: "totalUsers", value: sum(rows.map((r) => r.users)) },
        { metric: "pageViews", value: sum(rows.map((r) => r.pageViews)) },
        { metric: "avgSessionDuration", value: weighted((r) => r.avgSessionDuration) },
        { metric: "bounceRate", value: weighted((r) => r.bounceRate) },
        { metric: "engagementRate", value: weighted((r) => r.engagementRate) },
      );
    }

    return { rows, totals };
  },

  /**
   * GA4 multi-dimension report — query by any dimensions with any metrics.
   * Supports comparison (two date ranges), filtering, and ordering.
   */
  async getAnalyticsReport(
    userId: string,
    propertyId: string,
    options: {
      startDate: string;
      endDate: string;
      prevStartDate?: string;
      prevEndDate?: string;
      dimensions: string[];
      metrics: string[];
      dimensionFilter?: { fieldName: string; stringFilter: { value: string; matchType?: string } };
      orderBys?: Array<{ metric: { metricName: string }; desc: boolean }>;
      limit?: number;
    },
    accountId?: string,
  ) {
    const accessToken = await tokenForProperty(propertyId, accountId);

    const dateRanges: Array<{ startDate: string; endDate: string }> = [
      { startDate: options.startDate, endDate: options.endDate },
    ];
    if (options.prevStartDate && options.prevEndDate) {
      dateRanges.push({ startDate: options.prevStartDate, endDate: options.prevEndDate });
    }

    const body: Record<string, unknown> = {
      dateRanges,
      dimensions: options.dimensions.map(d => ({ name: d })),
      metrics: options.metrics.map(m => ({ name: m })),
      limit: String(options.limit ?? 50),
    };

    if (options.dimensionFilter) {
      body.dimensionFilter = {
        filter: {
          fieldName: options.dimensionFilter.fieldName,
          stringFilter: {
            value: options.dimensionFilter.stringFilter.value,
            matchType: options.dimensionFilter.stringFilter.matchType ?? "EXACT",
          },
        },
      };
    }

    if (options.orderBys && options.orderBys.length > 0) {
      body.orderBys = options.orderBys.map(o => ({
        metric: { metricName: o.metric.metricName },
        desc: o.desc,
      }));
    } else {
      // Default: order by first metric descending
      body.orderBys = [{ metric: { metricName: options.metrics[0] }, desc: true }];
    }

    const res = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Analytics report API failed");
      throw new GoogleServiceError("Failed to fetch Analytics report.", 502);
    }

    const data = (await res.json()) as {
      rows?: Array<{
        dimensionValues: Array<{ value: string }>;
        metricValues: Array<{ value: string }>;
      }>;
      totals?: Array<{
        metricValues: Array<{ value: string }>;
      }>;
    };

    const rows = (data.rows ?? []).map(r => ({
      dimensionValues: r.dimensionValues.map(dv => dv.value ?? ""),
      metricValues: r.metricValues.map(mv => Number(mv.value ?? 0)),
    }));

    const totals = data.totals?.[0]?.metricValues?.map((m, i) => ({
      metric: options.metrics[i],
      value: Number(m.value ?? 0),
    })) ?? [];

    return { rows, totals, metrics: options.metrics, dimensions: options.dimensions };
  },

  /**
   * GA4 Realtime report — current active users.
   */
  async getRealtimeReport(
    userId: string,
    propertyId: string,
    accountId?: string,
  ) {
    const accessToken = await tokenForProperty(propertyId, accountId);
    const res = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runRealtimeReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dimensions: [{ name: "country" }],
          metrics: [
            { name: "activeUsers" },
            { name: "screenPageViews" },
          ],
        }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Realtime report API failed");
      throw new GoogleServiceError("Failed to fetch realtime report.", 502);
    }

    const data = (await res.json()) as {
      rows?: Array<{
        dimensionValues: Array<{ value: string }>;
        metricValues: Array<{ value: string }>;
      }>;
      totals?: Array<{
        metricValues: Array<{ value: string }>;
      }>;
    };

    const totalActiveUsers = data.totals?.[0]?.metricValues?.[0]?.value
      ? Number(data.totals[0].metricValues[0].value)
      : 0;

    const totalPageViews = data.totals?.[0]?.metricValues?.[1]?.value
      ? Number(data.totals[0].metricValues[1].value)
      : 0;

    const byCountry = (data.rows ?? []).map(r => ({
      country: r.dimensionValues[0]?.value ?? "Unknown",
      activeUsers: Number(r.metricValues[0]?.value ?? 0),
      pageViews: Number(r.metricValues[1]?.value ?? 0),
    }));

    return { totalActiveUsers, totalPageViews, byCountry };
  },

  async getSheets(userId: string) {
    const records = await googleRepository.getSheetRecords(userId);
    return records.map((r: { spreadsheetId: string; title: string; updatedAt: Date; spreadsheetUrl: string; sheetTabName: string }) => ({
      id: r.spreadsheetId,
      name: r.title,
      modifiedTime: r.updatedAt.toISOString(),
      spreadsheetUrl: r.spreadsheetUrl,
      sheetTabName: r.sheetTabName,
    }));
  },

  async readSheet(userId: string, spreadsheetId: string, range = "A1:Z1000") {
    const accessToken = await getValidAccessToken(userId);
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Google Sheets API read failed");
      throw new GoogleServiceError("Failed to read Google Sheet.", 502);
    }

    const data = (await res.json()) as { values?: string[][] };
    return { values: data.values ?? [] };
  },

  async writeAuditTemplate(
    userId: string,
    spreadsheetId: string,
    sheetTabName: string,
    tasks: Array<Record<string, string | number | undefined>>,
  ) {
    const accessToken = await getValidAccessToken(userId);
    const headers = [
      "Date",
      "Task / Page",
      "For",
      "Type",
      "Outline",
      "Status",
      "Completed Date",
      "What has been done",
      "Feedback",
      "Feedback doc",
    ];

    const taskRows = tasks.map((t) => [
      t.dueDate ?? "",
      t.title ?? "",
      t.websiteUrl ?? "",
      t.workType ?? "",
      t.description ?? "",
      t.status ?? "",
      t.status === "done" ? new Date().toISOString().split("T")[0] : "",
      t.progress ? `${t.progress}%` : "",
      t.assignee ?? "",
      t.tags ? String(t.tags) : "",
    ]);

    const values = [headers, ...taskRows];

    // Clear the sheet first so removed/reordered tasks don't leave stale rows behind
    // The range (e.g. "Tasks!A1:J5000") must be fully URL-encoded, with :clear appended after
    const clearRange = encodeURIComponent(`${sheetTabName}!A1:J5000`);
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${clearRange}:clear`,
      { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } },
    );

    const writeRange = encodeURIComponent(`${sheetTabName}!A1:J${values.length}`);
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${writeRange}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ values }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Google Sheets write audit template failed");
      throw new GoogleServiceError("Failed to write audit template to Google Sheet.", 502);
    }

    await formatTaskSheet(accessToken, spreadsheetId, sheetTabName, headers.length);
    // Best-effort — no-op / harmless warning if banding already exists on this sheet
    await addTaskSheetBanding(accessToken, spreadsheetId, sheetTabName, headers.length);

    return { success: true };
  },

  async importTasksFromSheet(userId: string, spreadsheetId: string, range = "A1:Z1000") {
    const accessToken = await getValidAccessToken(userId);
    const record = await googleRepository.getSheetRecords(userId).then((rows) =>
      rows.find((r: { spreadsheetId: string }) => r.spreadsheetId === spreadsheetId),
    );
    const sheetName = record?.sheetTabName ?? "Tasks";

    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetName)}!${range}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Google Sheets read failed during import");
      throw new GoogleServiceError("Failed to read Google Sheet.", 502);
    }

    const data = (await res.json()) as { values?: string[][] };
    const rows = data.values ?? [];
    if (rows.length < 2) return [];

    const headers = rows[0].map((h) => h.toLowerCase().trim());
    const getIndex = (names: string[]) => {
      for (const name of names) {
        const idx = headers.indexOf(name.toLowerCase());
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const titleIdx = getIndex(["task / page", "task", "page", "title", "task/page"]);
    const descIdx = getIndex(["outline", "description"]);
    const forIdx = getIndex(["for", "website", "url", "website url"]);
    const typeIdx = getIndex(["type", "work type", "worktype", "category"]);
    const statusIdx = getIndex(["status"]);
    const dueIdx = getIndex(["date", "due date", "duedate"]);
    const doneIdx = getIndex(["completed date", "completed"]);
    const progressIdx = getIndex(["what has been done", "progress", "done"]);
    const assigneeIdx = getIndex(["feedback", "assignee", "assigned to"]);
    const tagsIdx = getIndex(["feedback doc", "tags", "docs"]);

    return rows.slice(1).map((row, i) => ({
      rowIndex: i + 2,
      title: titleIdx >= 0 ? row[titleIdx]?.trim() : "",
      description: descIdx >= 0 ? row[descIdx]?.trim() : "",
      websiteUrl: forIdx >= 0 ? row[forIdx]?.trim() : "",
      workType: typeIdx >= 0 ? row[typeIdx]?.trim() : "Technical SEO",
      status: statusIdx >= 0 ? mapSheetStatus(row[statusIdx]) : "todo",
      dueDate: dueIdx >= 0 ? row[dueIdx]?.trim() : "",
      completedDate: doneIdx >= 0 ? row[doneIdx]?.trim() : "",
      progressNote: progressIdx >= 0 ? row[progressIdx]?.trim() : "",
      assignee: assigneeIdx >= 0 ? row[assigneeIdx]?.trim() : "",
      tags: tagsIdx >= 0 ? row[tagsIdx]?.trim() : "",
    }));
  },

  async writeTasksToSheet(
    userId: string,
    spreadsheetId: string,
    tasks: Array<Record<string, string | number>>,
  ) {
    const accessToken = await getValidAccessToken(userId);
    // Look up the correct tab name from the stored sheet record — the sheet was
    // created with a user-specified tab name (default "Tasks"), NOT "Sheet1".
    const record = await googleRepository.getSheetRecords(userId).then((rows) =>
      rows.find((r: { spreadsheetId: string }) => r.spreadsheetId === spreadsheetId),
    );
    const sheetTabName = record?.sheetTabName ?? "Tasks";
    const headers = ["ID", "Title", "Description", "Assignee", "Priority", "Status", "Work Type", "Website", "Due Date", "Progress", "Tags"];
    const values = [
      headers,
      ...tasks.map((t) => [
        t.id ?? "",
        t.title ?? "",
        t.description ?? "",
        t.assignee ?? "",
        t.priority ?? "",
        t.status ?? "",
        t.workType ?? "",
        t.websiteUrl ?? "",
        t.dueDate ?? "",
        t.progress ?? 0,
        t.tags ?? "",
      ]),
    ];

    // Clear first to remove stale rows, then write
    const clearRange = encodeURIComponent(`${sheetTabName}!A1:K5000`);
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${clearRange}:clear`,
      { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } },
    );

    const writeRange = encodeURIComponent(`${sheetTabName}!A1:K${values.length}`);
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${writeRange}?valueInputOption=RAW`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ values }),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Google Sheets API write failed");
      throw new GoogleServiceError("Failed to write to Google Sheet.", 502);
    }

    // Apply the same clean formatting as writeAuditTemplate
    await formatTaskSheet(accessToken, spreadsheetId, sheetTabName, headers.length);

    const data = (await res.json()) as { updatedCells?: number };
    return { updatedCells: data.updatedCells ?? 0, rowsWritten: values.length };
  },

  async createTaskSheet(
    userId: string,
    title: string,
    options?: { sheetTabName?: string; locale?: string; timeZone?: string },
  ) {
    const accessToken = await getValidAccessToken(userId);
    const res = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        properties: {
          title,
          locale: options?.locale ?? "en_US",
          timeZone: options?.timeZone ?? "UTC",
        },
        sheets: [{ properties: { title: options?.sheetTabName ?? "Tasks" } }],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText }, "Google Sheets create failed");
      throw new GoogleServiceError("Failed to create Google Sheet.", 502);
    }

    const data = (await res.json()) as {
      spreadsheetId: string;
      spreadsheetUrl: string;
    };

    const sheetTabName = options?.sheetTabName ?? "Tasks";

    await googleRepository.createSheetRecord({
      userId,
      spreadsheetId: data.spreadsheetId,
      title,
      spreadsheetUrl: data.spreadsheetUrl,
      sheetTabName,
      locale: options?.locale ?? "en_US",
      timeZone: options?.timeZone ?? "UTC",
    });

    // Write the header row immediately and apply clean formatting so the
    // sheet looks designed from the moment it's created, before any tasks sync
    const headers = [
      "Date", "Task / Page", "For", "Type", "Outline",
      "Status", "Completed Date", "What has been done", "Feedback", "Feedback doc",
    ];
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${data.spreadsheetId}/values/${encodeURIComponent(sheetTabName)}!A1:J1?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [headers] }),
      },
    );
    await formatTaskSheet(accessToken, data.spreadsheetId, sheetTabName, headers.length);
    await addTaskSheetBanding(accessToken, data.spreadsheetId, sheetTabName, headers.length);

    return {
      spreadsheetId: data.spreadsheetId,
      spreadsheetUrl: data.spreadsheetUrl,
    };
  },

  async deleteSheet(userId: string, spreadsheetId: string) {
    const accessToken = await getValidAccessToken(userId);
    try {
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${spreadsheetId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );

      if (!res.ok) {
        const errText = await res.text();
        logger.error({ errText }, "Google Drive delete (sheet) failed");
      }
    } catch (error) {
      logger.error({ error }, "Google Drive delete (sheet) error, removing from DB only");
    }

    await googleRepository.deleteSheetRecord(userId, spreadsheetId);

    return { success: true };
  },
};
