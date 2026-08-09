/** Shared `?limit=&offset=` parsing for every list endpoint. */

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

export interface PageParams {
  limit: number;
  offset: number;
}

export function parsePageParams(searchParams: URLSearchParams): PageParams {
  const limitRaw = Number.parseInt(searchParams.get("limit") ?? "", 10);
  const offsetRaw = Number.parseInt(searchParams.get("offset") ?? "", 10);

  const limit = Number.isFinite(limitRaw) && limitRaw > 0
    ? Math.min(limitRaw, MAX_PAGE_LIMIT)
    : DEFAULT_PAGE_LIMIT;
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;

  return { limit, offset };
}

export interface Page<T> {
  data: T[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

export function paginate<T>(data: T[], params: PageParams, total: number): Page<T> {
  return {
    data,
    pagination: {
      limit: params.limit,
      offset: params.offset,
      total,
      hasMore: params.offset + data.length < total,
    },
  };
}
