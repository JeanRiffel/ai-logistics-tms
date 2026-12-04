import { ApiErrorResponseSchema } from '@tms/shared';
import type { z } from 'zod';
import { ApiClientError, ClientErrorCode } from './api-client-error.js';

export interface HttpClientOptions {
  /** Base URL of the API, e.g. `http://localhost:3333`. */
  baseUrl: string;
  /** Custom fetch implementation (useful for tests, Next.js caching options, or instrumentation). */
  fetch?: typeof globalThis.fetch;
  /** Headers sent with every request (e.g. authorization). */
  headers?: Record<string, string>;
  /** Per-request timeout in milliseconds. Defaults to 10 seconds. */
  timeoutMs?: number;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /**
   * Non-2xx statuses whose body still matches the success schema
   * (e.g. a health check answering `503` with a degraded report).
   */
  acceptStatuses?: number[];
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpClient {
  request<TSchema extends z.ZodType>(
    method: HttpMethod,
    path: string,
    schema: TSchema,
    options?: RequestOptions,
  ): Promise<z.infer<TSchema>>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
/** Set by the API on every response; also repeated inside its error envelope. */
const REQUEST_ID_HEADER = 'x-request-id';

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async request(method, path, schema, requestOptions = {}) {
      const url = buildUrl(baseUrl, path, requestOptions.query);
      const headers: Record<string, string> = {
        accept: 'application/json',
        ...options.headers,
        ...requestOptions.headers,
      };
      let body: string | undefined;
      if (requestOptions.body !== undefined) {
        headers['content-type'] = 'application/json';
        body = JSON.stringify(requestOptions.body);
      }

      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = requestOptions.signal
        ? AbortSignal.any([requestOptions.signal, timeoutSignal])
        : timeoutSignal;

      let response: Response;
      let payload: unknown;
      try {
        response = await fetchImpl(url, { method, headers, body, signal });
        // Inside the `try`: the connection can drop or time out while the body is being read.
        payload = await readJson(response);
      } catch (cause) {
        // The message never includes the URL (it may carry internal hosts or credentials).
        // Diagnostics stay available server-side through `cause`.
        const timedOut = timeoutSignal.aborted;
        throw new ApiClientError(
          timedOut ? `Request timed out after ${timeoutMs}ms` : 'Network error calling the API',
          {
            status: 0,
            code: timedOut ? ClientErrorCode.Timeout : ClientErrorCode.NetworkError,
            cause,
          },
        );
      }

      const accepted = response.ok || requestOptions.acceptStatuses?.includes(response.status);

      if (!accepted) {
        throw toApiClientError(response, payload);
      }

      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        throw new ApiClientError(`Response from ${method} ${path} does not match the contract`, {
          status: response.status,
          code: ClientErrorCode.InvalidResponse,
          requestId: response.headers.get(REQUEST_ID_HEADER) ?? undefined,
          cause: parsed.error,
        });
      }
      return parsed.data;
    },
  };
}

function buildUrl(baseUrl: string, path: string, query: RequestOptions['query']): string {
  const url = new URL(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toApiClientError(response: Response, payload: unknown): ApiClientError {
  const diagnostics = {
    status: response.status,
    requestId: response.headers.get(REQUEST_ID_HEADER) ?? undefined,
    retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')),
  };
  const parsed = ApiErrorResponseSchema.safeParse(payload);
  if (parsed.success) {
    const { code, message, details, requestId } = parsed.data.error;
    return new ApiClientError(message, {
      ...diagnostics,
      code,
      details,
      requestId: requestId ?? diagnostics.requestId,
    });
  }
  // Not the API's envelope, e.g. an HTML page from a proxy in front of it.
  return new ApiClientError(`Unexpected HTTP ${response.status} response`, {
    ...diagnostics,
    code: ClientErrorCode.UnexpectedStatus,
  });
}

/** Only the delay-in-seconds form, which is what the API sends; an HTTP date is ignored. */
function parseRetryAfter(value: string | null): number | undefined {
  return value !== null && /^\d+$/.test(value) ? Number(value) : undefined;
}
