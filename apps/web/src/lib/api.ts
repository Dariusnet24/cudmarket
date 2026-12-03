const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

let accessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;
  requestId?: string;

  constructor(message: string, status = 500, code = 'ERROR', details?: unknown, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  if (!path) return '';
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function assetUrl(path?: string | null): string {
  if (!path) return '';
  return apiUrl(path);
}

function getCsrf(): string {
  return sessionStorage.getItem('cud_csrf') || '';
}

export function setCsrf(token: string) {
  sessionStorage.setItem('cud_csrf', token);
}

export function clearCsrf() {
  sessionStorage.removeItem('cud_csrf');
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const error = body?.error ?? {};
    throw new ApiError(
      error.message || 'Ocurrió un error inesperado',
      response.status,
      error.code || 'ERROR',
      error.details,
      error.requestId,
    );
  }
  return body as T;
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        let csrf = getCsrf();
        if (!csrf) {
          const csrfResponse = await fetch(apiUrl('/api/v1/auth/csrf'), {
            credentials: 'include',
          });
          if (!csrfResponse.ok) return false;
          const csrfBody = await csrfResponse.json();
          csrf = csrfBody.data.csrfToken;
          setCsrf(csrf);
        }
        const response = await fetch(apiUrl('/api/v1/auth/refresh'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CSRF-Token': csrf },
        });
        if (!response.ok) return false;
        const body = await response.json();
        accessToken = body.data.accessToken;
        setCsrf(body.data.csrfToken);
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipRefresh?: boolean;
  formData?: FormData;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, skipRefresh, formData, headers, ...rest } = options;
  const finalHeaders = new Headers(headers);
  if (accessToken) finalHeaders.set('Authorization', `Bearer ${accessToken}`);
  if (body !== undefined) finalHeaders.set('Content-Type', 'application/json');
  const response = await fetch(apiUrl(path), {
    ...rest,
    credentials: 'include',
    headers: finalHeaders,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (response.status === 401 && !skipRefresh && !path.includes('/auth/')) {
    const refreshed = await tryRefresh();
    if (refreshed) return request<T>(path, { ...options, skipRefresh: true });
  }
  return parseResponse<T>(response);
}

export async function bootstrapSession(): Promise<{ accessToken: string } | null> {
  // En despliegue same-origin podemos evitar un refresh innecesario si no hay
  // marcador de sesión. Con API en otro dominio no es legible y se intenta igual.
  if (!API_BASE && !document.cookie.split('; ').some((cookie) => cookie.startsWith('cud_session='))) {
    return null;
  }
  const ok = await tryRefresh();
  if (!ok) {
    document.cookie = 'cud_session=; Max-Age=0; path=/';
    return null;
  }
  return { accessToken: accessToken as string };
}

export const api = {
  get<T>(path: string) {
    return request<T>(path);
  },
  post<T>(path: string, body?: unknown) {
    return request<T>(path, { method: 'POST', body });
  },
  patch<T>(path: string, body?: unknown) {
    return request<T>(path, { method: 'PATCH', body });
  },
  delete<T>(path: string) {
    return request<T>(path, { method: 'DELETE' });
  },
  upload<T>(path: string, formData: FormData) {
    return request<T>(path, { method: 'POST', formData });
  },
  refresh: tryRefresh,
};

export async function authRequest<T>(
  path: string,
  body?: unknown,
  method = 'POST',
): Promise<T> {
  const response = await fetch(apiUrl(path), {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return parseResponse<T>(response);
}

export async function csrfRequest(): Promise<string> {
  const response = await fetch(apiUrl('/api/v1/auth/csrf'), { credentials: 'include' });
  const body = await parseResponse<{ data: { csrfToken: string } }>(response);
  setCsrf(body.data.csrfToken);
  return body.data.csrfToken;
}
