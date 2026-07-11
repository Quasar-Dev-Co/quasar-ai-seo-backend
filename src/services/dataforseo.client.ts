import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

export interface DataForSEOKeyword {
  keyword: string;
  searchVolume: number;
  competition: number | null;
  cpc: number | null;
  position: number | null;
  url: string | null;
}

export interface DataForSEOCompetitor {
  domain: string;
  visibility: number | null;
  estimatedTraffic: bigint | null;
  keywordsCount: number | null;
  relevance: number | null;
}

interface DataForSEOResponse<T> {
  version: string;
  status_code: number;
  status_message: string;
  time: string;
  cost: number;
  tasks_count: number;
  tasks_error: number;
  tasks: Array<{
    id: string;
    status_code: number;
    status_message: string;
    time: string;
    cost: number;
    result_count: number;
    result: T[] | null;
  }> | null;
}

function getAuthHeader(): string {
  const credentials = `${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`;
  return `Basic ${Buffer.from(credentials).toString("base64")}`;
}

async function dataForSEORequest<T>(
  path: string,
  payload: unknown[],
): Promise<DataForSEOResponse<T>> {
  const url = `${env.DATAFORSEO_BASE_URL}${path}`;

  logger.debug({ url, payloadSize: payload.length }, "DataForSEO API request");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: getAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json()) as DataForSEOResponse<T>;

    if (data.status_code !== 20000) {
      throw new Error(`DataForSEO error: ${data.status_message} (code: ${data.status_code})`);
    }

    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export const dataForSEOClient = {
  async fetchKeywordsForSite(
    target: string,
    locationCode: number,
    languageCode: string,
    limit: number = 100,
  ): Promise<DataForSEOKeyword[]> {
    const response = await dataForSEORequest<
      {
        keyword: string;
        search_volume: number;
        competition: number;
        cpc: number;
      }
    >("/v3/keywords_data/google/keywords_for_site/live", [
      {
        target,
        location_code: locationCode,
        language_code: languageCode,
        limit,
      },
    ]);

    const task = response.tasks?.[0];
    if (!task || !task.result) return [];

    return task.result.map((item) => ({
      keyword: item.keyword,
      searchVolume: item.search_volume ?? 0,
      competition: item.competition ?? null,
      cpc: item.cpc ?? null,
      position: null,
      url: null,
    }));
  },

  async fetchCompetitors(
    target: string,
    locationCode: number,
    languageCode: string,
    limit: number = 20,
  ): Promise<DataForSEOCompetitor[]> {
    const response = await dataForSEORequest<{
      items: Array<{
        domain: string;
        intersections: number;
        avg_position: number;
        full_domain_metrics: {
          organic: {
            etv: number;
            count: number;
          };
        };
      }>;
    }>("/v3/dataforseo_labs/google/competitors_domain/live", [
      {
        target,
        location_code: locationCode,
        language_code: languageCode,
        limit,
      },
    ]);

    const task = response.tasks?.[0];
    if (!task || !task.result || task.result.length === 0) return [];

    const items = task.result[0].items ?? [];

    return items.map((item) => ({
      domain: item.domain,
      visibility: item.intersections ?? null,
      estimatedTraffic: item.full_domain_metrics?.organic?.etv != null ? BigInt(Math.round(item.full_domain_metrics.organic.etv)) : null,
      keywordsCount: item.full_domain_metrics?.organic?.count ?? null,
      relevance: item.avg_position ?? null,
    }));
  },
};
