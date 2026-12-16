import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import type { ApiError, SyncRequest, SyncResponse } from './api.models';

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

/**
 * Thin HTTP client for the Kerno sync API. The production browser client only
 * needs the two sync operations; all other endpoints remain available for
 * scripts and future clients.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api';

  pull(since: number): Promise<SyncResponse> {
    return this.run(
      this.http.get<SyncResponse>(`${this.baseUrl}/sync`, {
        params: { since },
      }),
    );
  }

  push(request: SyncRequest): Promise<SyncResponse> {
    return this.run(this.http.post<SyncResponse>(`${this.baseUrl}/sync`, request));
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
              ? 'Kerno server is unreachable'
              : `Request failed with status ${error.status}`;
        throw new ApiRequestError(error.status, body?.code ?? 'request_failed', message);
      }
      throw error;
    }
  }
}
