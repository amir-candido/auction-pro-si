export interface ApiErrorEnvelope {
  error: string;
  request_id: string;
}

export class StaffApiError extends Error {
  readonly code: string;
  readonly requestId?: string;
  readonly status: number;

  constructor(code: string, status: number, requestId?: string) {
    super(code);
    this.name = 'StaffApiError';
    this.code = code;
    this.requestId = requestId;
    this.status = status;
  }
}

export interface StaffApiClient {
  get<T>(path: string): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
}

export function createStaffApiClient(
  apiBaseUrl: string,
  bearerToken: string,
  fetchImpl: typeof fetch = fetch,
  requestIdFactory: () => string = () => crypto.randomUUID(),
): StaffApiClient {
  return {
    async get<T>(path: string): Promise<T> {
      const response = await fetchImpl(
        `${apiBaseUrl.replace(/\/$/, '')}${path}`,
        requestOptions('GET'),
      );
      return parseResponse<T>(response);
    },
    async put<T>(path: string, body: unknown): Promise<T> {
      const response = await fetchImpl(
        `${apiBaseUrl.replace(/\/$/, '')}${path}`,
        requestOptions('PUT', body),
      );
      return parseResponse<T>(response);
    },
    async post<T>(path: string, body?: unknown): Promise<T> {
      const response = await fetchImpl(
        `${apiBaseUrl.replace(/\/$/, '')}${path}`,
        requestOptions('POST', body),
      );
      return parseResponse<T>(response);
    },
  };

  function requestOptions(method: 'GET' | 'PUT' | 'POST', body?: unknown): RequestInit {
    return {
      headers: {
        authorization: `Bearer ${bearerToken}`,
        ...(method !== 'GET' ? { 'content-type': 'application/json' } : {}),
        'x-request-id': requestIdFactory(),
      },
      method,
      ...(method !== 'GET' ? { body: JSON.stringify(body ?? {}) } : {}),
    };
  }

  async function parseResponse<T>(response: Response): Promise<T> {
    const body = (await response.json()) as T | ApiErrorEnvelope;

    if (!response.ok) {
      const error = body as Partial<ApiErrorEnvelope>;
      throw new StaffApiError(
        typeof error.error === 'string' ? error.error : 'staff_api_error',
        response.status,
        typeof error.request_id === 'string' ? error.request_id : undefined,
      );
    }

    return body as T;
  }
}

export function classifyApiError(
  error: unknown,
): 'forbidden' | 'server-error' | 'unauthorized' | 'unknown' {
  if (!(error instanceof StaffApiError)) return 'unknown';
  if (error.status === 401) return 'unauthorized';
  if (error.status === 403) return 'forbidden';
  if (error.status >= 500) return 'server-error';
  return 'unknown';
}

export function safeApiErrorMessage(error: unknown): string {
  const state = classifyApiError(error);
  if (state === 'unauthorized') return 'Your staff session is no longer authorized.';
  if (state === 'forbidden') return 'Your staff role cannot access this tenant or page.';
  if (state === 'server-error') return 'AuctionPro is temporarily unavailable. Try again shortly.';
  return 'The request could not be completed.';
}
