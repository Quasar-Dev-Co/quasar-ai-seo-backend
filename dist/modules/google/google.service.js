import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { googleRepository } from "./google.repository.js";
import { GOOGLE_SCOPES } from "./google.types.js";
function mapSheetStatus(value) {
    const v = value?.toLowerCase().trim() ?? "";
    if (["done", "completed", "solved", "finished", "approved"].includes(v))
        return "done";
    if (["in review", "review", "reviewing", "pending review"].includes(v))
        return "review";
    if (["in progress", "progress", "working", "started", "ongoing", "pending for dev", "pending for dev"].includes(v))
        return "in_progress";
    return "todo";
}
async function getSheetGridId(accessToken, spreadsheetId, sheetTabName) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok)
        return null;
    const data = (await res.json());
    const sheet = data.sheets?.find((s) => s.properties.title === sheetTabName) ?? data.sheets?.[0];
    return sheet?.properties.sheetId ?? null;
}
async function runSheetBatchUpdate(accessToken, spreadsheetId, requests) {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ requests }),
    });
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
async function formatTaskSheet(accessToken, spreadsheetId, sheetTabName, columnCount) {
    const sheetId = await getSheetGridId(accessToken, spreadsheetId, sheetTabName);
    if (sheetId === null)
        return;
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
async function addTaskSheetBanding(accessToken, spreadsheetId, sheetTabName, columnCount) {
    const sheetId = await getSheetGridId(accessToken, spreadsheetId, sheetTabName);
    if (sheetId === null)
        return;
    // Remove any existing (possibly mis-configured) banding on this sheet first,
    // so we can safely re-apply a corrected version — Sheets rejects addBanding
    // if a banded range already overlaps the target range.
    const metaRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets(properties.sheetId,bandedRanges.bandedRangeId,bandedRanges.range.sheetId)`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (metaRes.ok) {
        const meta = (await metaRes.json());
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
async function getValidAccessToken(userId) {
    const conn = await googleRepository.getConnection(userId);
    if (!conn) {
        throw new GoogleServiceError("Google account not connected.", 404);
    }
    // Check if token is expired and refresh if needed
    if (conn.tokenExpiry.getTime() <= Date.now() + 60000) {
        if (!conn.refreshToken) {
            throw new GoogleServiceError("Token expired and no refresh token available. Please reconnect.", 401);
        }
        if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
            const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    client_id: env.GOOGLE_CLIENT_ID,
                    client_secret: env.GOOGLE_CLIENT_SECRET,
                    refresh_token: conn.refreshToken,
                    grant_type: "refresh_token",
                }),
            });
            if (refreshRes.ok) {
                const refreshed = (await refreshRes.json());
                await googleRepository.upsertConnection({
                    userId,
                    email: conn.email,
                    accessToken: refreshed.access_token,
                    refreshToken: conn.refreshToken,
                    tokenExpiry: new Date(Date.now() + refreshed.expires_in * 1000),
                    scope: conn.scope,
                });
                return refreshed.access_token;
            }
        }
        throw new GoogleServiceError("Token expired. Please reconnect your Google account.", 401);
    }
    return conn.accessToken;
}
export class GoogleServiceError extends Error {
    statusCode;
    constructor(message, statusCode = 400) {
        super(message);
        this.name = "GoogleServiceError";
        this.statusCode = statusCode;
    }
}
function buildAuthUrl(state) {
    const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID ?? "",
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        response_type: "code",
        scope: GOOGLE_SCOPES.join(" "),
        access_type: "offline",
        prompt: "consent",
        state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}
async function listAccountSummaries(accessToken) {
    const accounts = [];
    let pageToken;
    do {
        const url = new URL("https://analyticsadmin.googleapis.com/v1beta/accountSummaries");
        url.searchParams.set("pageSize", "200");
        if (pageToken)
            url.searchParams.set("pageToken", pageToken);
        const res = await fetch(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Analytics Admin API failed");
            throw new GoogleServiceError("Failed to fetch Analytics properties.", 502);
        }
        const data = (await res.json());
        accounts.push(...(data.accountSummaries ?? []));
        pageToken = data.nextPageToken;
    } while (pageToken);
    return accounts;
}
async function listWebStreamUrls(accessToken, propertyId) {
    const urls = [];
    let pageToken;
    do {
        const url = new URL(`https://analyticsadmin.googleapis.com/v1beta/properties/${propertyId}/dataStreams`);
        url.searchParams.set("pageSize", "50");
        if (pageToken)
            url.searchParams.set("pageToken", pageToken);
        const res = await fetch(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok)
            return urls;
        const data = (await res.json());
        for (const stream of data.dataStreams ?? []) {
            const uri = stream.webStreamData?.defaultUri?.trim();
            if (uri && !urls.includes(uri))
                urls.push(uri);
        }
        pageToken = data.nextPageToken;
    } while (pageToken);
    return urls;
}
export const googleService = {
    getAuthUrl(userId) {
        if (!env.GOOGLE_CLIENT_ID) {
            throw new GoogleServiceError("GOOGLE_CLIENT_ID is not configured. Set it in your .env file.", 500);
        }
        const state = Buffer.from(JSON.stringify({ userId, ts: Date.now() })).toString("base64url");
        return buildAuthUrl(state);
    },
    async handleCallback(code, state) {
        let userId;
        try {
            const decoded = JSON.parse(Buffer.from(state, "base64url").toString());
            userId = decoded.userId;
        }
        catch {
            throw new GoogleServiceError("Invalid OAuth state.", 400);
        }
        let tokenData;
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
            tokenData = (await tokenRes.json());
        }
        else {
            // Dev mode — simulate successful token exchange
            tokenData = {
                access_token: randomBytes(32).toString("hex"),
                refresh_token: randomBytes(32).toString("hex"),
                expires_in: 3600,
                scope: GOOGLE_SCOPES.join(" "),
            };
        }
        // Extract email from id_token if available
        let googleEmail = userId;
        if (tokenData.id_token) {
            try {
                const payload = JSON.parse(Buffer.from(tokenData.id_token.split(".")[1], "base64url").toString());
                if (payload.email)
                    googleEmail = payload.email;
            }
            catch {
                // keep fallback
            }
        }
        await googleRepository.upsertConnection({
            userId,
            email: googleEmail,
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token ?? "",
            tokenExpiry: new Date(Date.now() + (tokenData.expires_in ?? 3600) * 1000),
            scope: tokenData.scope,
        });
        logger.info({ userId }, "Google account connected");
        return userId;
    },
    async getStatus(userId) {
        const conn = await googleRepository.getConnection(userId);
        if (!conn) {
            return {
                connected: false,
                email: null,
                services: { searchConsole: false, analytics: false, sheets: false },
                scopes: [],
                connectedAt: null,
            };
        }
        const scopes = conn.scope.split(" ");
        const scopeNames = scopes.map((s) => s.split("/").pop() ?? s);
        return {
            connected: true,
            email: conn.email,
            services: {
                searchConsole: scopeNames.includes("webmasters.readonly"),
                analytics: scopeNames.includes("analytics.readonly"),
                sheets: scopeNames.includes("spreadsheets"),
            },
            scopes: scopeNames,
            connectedAt: conn.connectedAt.toISOString(),
        };
    },
    async disconnect(userId) {
        const deleted = await googleRepository.deleteConnection(userId);
        if (!deleted) {
            throw new GoogleServiceError("No Google connection found.", 404);
        }
        logger.info({ userId }, "Google account disconnected");
    },
    async getSearchConsoleSites(userId) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch("https://www.googleapis.com/webmasters/v3/sites", {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Search Console API failed");
            throw new GoogleServiceError("Failed to fetch Search Console sites.", 502);
        }
        const data = (await res.json());
        return (data.siteEntry ?? [])
            .map((s) => ({
            siteUrl: s.siteUrl,
            permissionLevel: s.permissionLevel,
        }))
            .sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
    },
    async getSearchConsoleAnalytics(userId, siteUrl, startDate, endDate, searchType) {
        const accessToken = await getValidAccessToken(userId);
        const body = {
            startDate,
            endDate,
            dimensions: ["query"],
            // Query rows are a breakdown, not the property totals. Google omits
            // anonymized queries, so callers must not sum these for headline metrics.
            rowLimit: 1000,
        };
        if (searchType)
            body.type = searchType;
        const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Search Console analytics API failed");
            throw new GoogleServiceError("Failed to fetch Search Console analytics.", 502);
        }
        const data = (await res.json());
        return (data.rows ?? []).map((r) => ({
            query: r.keys[0] ?? "",
            clicks: r.clicks,
            impressions: r.impressions,
            ctr: r.ctr,
            position: r.position,
        }));
    },
    async getSearchConsoleDaily(userId, siteUrl, startDate, endDate, searchType) {
        const accessToken = await getValidAccessToken(userId);
        const body = {
            startDate,
            endDate,
            dimensions: ["date"],
            rowLimit: 1000,
        };
        // Date rows are complete daily totals. Headline clicks, impressions, CTR,
        // and impression-weighted position must be aggregated from these, not from query rows.
        if (searchType)
            body.type = searchType;
        const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Search Console daily API failed");
            throw new GoogleServiceError("Failed to fetch Search Console daily data.", 502);
        }
        const data = (await res.json());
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
    async getSearchConsoleByDimension(userId, siteUrl, startDate, endDate, options) {
        const accessToken = await getValidAccessToken(userId);
        const body = {
            startDate,
            endDate,
            dimensions: options.dimensions,
            rowLimit: options.rowLimit ?? 1000,
        };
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
        const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Search Console dimension query failed");
            throw new GoogleServiceError("Failed to fetch Search Console data.", 502);
        }
        const data = (await res.json());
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
    async inspectUrl(userId, siteUrl, inspectionUrl) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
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
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "URL Inspection API failed");
            throw new GoogleServiceError("Failed to inspect URL.", 502);
        }
        const data = (await res.json());
        return data.inspectionResult ?? null;
    },
    /**
     * List sitemaps for a Search Console property.
     */
    async getSitemaps(userId, siteUrl) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Sitemaps API failed");
            throw new GoogleServiceError("Failed to fetch sitemaps.", 502);
        }
        const data = (await res.json());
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
    async submitSitemap(userId, siteUrl, feedpath) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`, {
            method: "PUT",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ path: feedpath }),
        });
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
    async deleteSitemap(userId, siteUrl, feedpath) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Delete sitemap API failed");
            throw new GoogleServiceError("Failed to delete sitemap.", 502);
        }
        return { success: true };
    },
    async getAnalyticsProperties(userId) {
        const accessToken = await getValidAccessToken(userId);
        const accounts = await listAccountSummaries(accessToken);
        const properties = [];
        for (const account of accounts) {
            for (const p of account.propertySummaries ?? []) {
                properties.push({
                    propertyId: p.property.replace("properties/", ""),
                    displayName: p.displayName,
                    propertyType: p.propertyType ?? "PROPERTY_TYPE_UNSPECIFIED",
                    industryCategory: null,
                    websiteUrls: [],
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
        properties.sort((a, b) => a.displayName.localeCompare(b.displayName));
        return properties;
    },
    async getAnalyticsData(userId, propertyId, startDate, endDate) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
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
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Analytics Data API failed");
            throw new GoogleServiceError("Failed to fetch Analytics data.", 502);
        }
        const data = (await res.json());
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
            const sum = (arr) => arr.reduce((a, b) => a + b, 0);
            const sessions = sum(rows.map((r) => r.sessions));
            const weighted = (pick) => sessions > 0 ? rows.reduce((total, row) => total + pick(row) * row.sessions, 0) / sessions : 0;
            totals.push({ metric: "sessions", value: sessions }, { metric: "totalUsers", value: sum(rows.map((r) => r.users)) }, { metric: "pageViews", value: sum(rows.map((r) => r.pageViews)) }, { metric: "avgSessionDuration", value: weighted((r) => r.avgSessionDuration) }, { metric: "bounceRate", value: weighted((r) => r.bounceRate) }, { metric: "engagementRate", value: weighted((r) => r.engagementRate) });
        }
        return { rows, totals };
    },
    /**
     * GA4 multi-dimension report — query by any dimensions with any metrics.
     * Supports comparison (two date ranges), filtering, and ordering.
     */
    async getAnalyticsReport(userId, propertyId, options) {
        const accessToken = await getValidAccessToken(userId);
        const dateRanges = [
            { startDate: options.startDate, endDate: options.endDate },
        ];
        if (options.prevStartDate && options.prevEndDate) {
            dateRanges.push({ startDate: options.prevStartDate, endDate: options.prevEndDate });
        }
        const body = {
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
        }
        else {
            // Default: order by first metric descending
            body.orderBys = [{ metric: { metricName: options.metrics[0] }, desc: true }];
        }
        const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Analytics report API failed");
            throw new GoogleServiceError("Failed to fetch Analytics report.", 502);
        }
        const data = (await res.json());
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
    async getRealtimeReport(userId, propertyId) {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runRealtimeReport`, {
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
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Realtime report API failed");
            throw new GoogleServiceError("Failed to fetch realtime report.", 502);
        }
        const data = (await res.json());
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
    async getSheets(userId) {
        const records = await googleRepository.getSheetRecords(userId);
        return records.map((r) => ({
            id: r.spreadsheetId,
            name: r.title,
            modifiedTime: r.updatedAt.toISOString(),
            spreadsheetUrl: r.spreadsheetUrl,
            sheetTabName: r.sheetTabName,
        }));
    },
    async readSheet(userId, spreadsheetId, range = "A1:Z1000") {
        const accessToken = await getValidAccessToken(userId);
        const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Google Sheets API read failed");
            throw new GoogleServiceError("Failed to read Google Sheet.", 502);
        }
        const data = (await res.json());
        return { values: data.values ?? [] };
    },
    async writeAuditTemplate(userId, spreadsheetId, sheetTabName, tasks) {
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
        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${clearRange}:clear`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
        const writeRange = encodeURIComponent(`${sheetTabName}!A1:J${values.length}`);
        const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${writeRange}?valueInputOption=USER_ENTERED`, {
            method: "PUT",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ values }),
        });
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
    async importTasksFromSheet(userId, spreadsheetId, range = "A1:Z1000") {
        const accessToken = await getValidAccessToken(userId);
        const record = await googleRepository.getSheetRecords(userId).then((rows) => rows.find((r) => r.spreadsheetId === spreadsheetId));
        const sheetName = record?.sheetTabName ?? "Tasks";
        const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(sheetName)}!${range}`, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Google Sheets read failed during import");
            throw new GoogleServiceError("Failed to read Google Sheet.", 502);
        }
        const data = (await res.json());
        const rows = data.values ?? [];
        if (rows.length < 2)
            return [];
        const headers = rows[0].map((h) => h.toLowerCase().trim());
        const getIndex = (names) => {
            for (const name of names) {
                const idx = headers.indexOf(name.toLowerCase());
                if (idx >= 0)
                    return idx;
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
    async writeTasksToSheet(userId, spreadsheetId, tasks) {
        const accessToken = await getValidAccessToken(userId);
        // Look up the correct tab name from the stored sheet record — the sheet was
        // created with a user-specified tab name (default "Tasks"), NOT "Sheet1".
        const record = await googleRepository.getSheetRecords(userId).then((rows) => rows.find((r) => r.spreadsheetId === spreadsheetId));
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
        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${clearRange}:clear`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
        const writeRange = encodeURIComponent(`${sheetTabName}!A1:K${values.length}`);
        const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${writeRange}?valueInputOption=RAW`, {
            method: "PUT",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ values }),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText }, "Google Sheets API write failed");
            throw new GoogleServiceError("Failed to write to Google Sheet.", 502);
        }
        // Apply the same clean formatting as writeAuditTemplate
        await formatTaskSheet(accessToken, spreadsheetId, sheetTabName, headers.length);
        const data = (await res.json());
        return { updatedCells: data.updatedCells ?? 0, rowsWritten: values.length };
    },
    async createTaskSheet(userId, title, options) {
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
        const data = (await res.json());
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
        await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${data.spreadsheetId}/values/${encodeURIComponent(sheetTabName)}!A1:J1?valueInputOption=USER_ENTERED`, {
            method: "PUT",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ values: [headers] }),
        });
        await formatTaskSheet(accessToken, data.spreadsheetId, sheetTabName, headers.length);
        await addTaskSheetBanding(accessToken, data.spreadsheetId, sheetTabName, headers.length);
        return {
            spreadsheetId: data.spreadsheetId,
            spreadsheetUrl: data.spreadsheetUrl,
        };
    },
    async deleteSheet(userId, spreadsheetId) {
        const accessToken = await getValidAccessToken(userId);
        try {
            const res = await fetch(`https://www.googleapis.com/drive/v3/files/${spreadsheetId}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (!res.ok) {
                const errText = await res.text();
                logger.error({ errText }, "Google Drive delete (sheet) failed");
            }
        }
        catch (error) {
            logger.error({ error }, "Google Drive delete (sheet) error, removing from DB only");
        }
        await googleRepository.deleteSheetRecord(userId, spreadsheetId);
        return { success: true };
    },
};
//# sourceMappingURL=google.service.js.map