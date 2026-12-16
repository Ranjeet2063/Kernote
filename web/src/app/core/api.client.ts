import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import type {
  ApiError,
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  SyncRequest,
  SyncResponse,
  UserPublic,
  VerifyEmailRequest,
} from './api.models';
import { I18nService } from './i18n.service';
import { readMigratedStorage } from './legacy-storage';

export const AUTH_TOKEN_KEY = 'kernote.auth.token';
const LEGACY_AUTH_TOKEN_KEY = 'kerno.auth.token';

/** Error raised for any failed API call, including network failures (status 0). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function readStoredToken(): string | null {
  try {
    return readMigratedStorage(AUTH_TOKEN_KEY, LEGACY_AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Thin HTTP client for the Kernote API. Owns the optional bearer token so every
 * sync/data request is authenticated when an account is signed in; without a
 * token the rest of the app never calls data endpoints.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(I18nService);
  private readonly baseUrl = '/api';
  private readonly token = signal<string | null>(readStoredToken());

  getToken(): string | null {
    return this.token();
  }

  setToken(token: string | null): void {
    this.token.set(token);
    try {
      if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
      else localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // Storage may be unavailable in private mode; the in-memory token still works.
    }
  }

  pull(since: number): Promise<SyncResponse> {
    return this.run(
      this.http.get<SyncResponse>(`${this.baseUrl}/sync`, {
        params: { since },
        headers: this.authHeaders(),
      }),
    );
  }

  push(request: SyncRequest): Promise<SyncResponse> {
    return this.run(
      this.http.post<SyncResponse>(`${this.baseUrl}/sync`, request, {
        headers: this.authHeaders(),
      }),
    );
  }

  register(request: RegisterRequest): Promise<AuthResponse> {
    return this.run(this.http.post<AuthResponse>(`${this.baseUrl}/auth/register`, request));
  }

  login(request: LoginRequest): Promise<AuthResponse> {
    return this.run(this.http.post<AuthResponse>(`${this.baseUrl}/auth/login`, request));
  }

  verifyEmail(request: VerifyEmailRequest): Promise<void> {
    return this.run(this.http.post<void>(`${this.baseUrl}/auth/verify-email`, request));
  }

  resendVerification(): Promise<void> {
    return this.run(
      this.http.post<void>(
        `${this.baseUrl}/auth/resend-verification`,
        {},
        { headers: this.authHeaders() },
      ),
    );
  }

  me(): Promise<UserPublic> {
    return this.run(
      this.http.get<UserPublic>(`${this.baseUrl}/auth/me`, { headers: this.authHeaders() }),
    );
  }

  logout(): Promise<void> {
    return this.run(
      this.http.post<void>(`${this.baseUrl}/auth/logout`, {}, { headers: this.authHeaders() }),
    );
  }

  private authHeaders(): Record<string, string> {
    const token = this.token();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private async run<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        const body = (error.error ?? null) as Partial<ApiError> | null;
        const message =
          typeof body?.message === 'string'
            ? body.message
            : error.status === 0
              ? this.i18n.t('errors.serverUnreachable')
              : this.i18n.t('errors.requestFailed', { status: error.status });
        throw new ApiRequestError(error.status, body?.code ?? 'request_failed', message);
      }
      throw error;
    }
  }
}
