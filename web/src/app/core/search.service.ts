import { Injectable, signal } from '@angular/core';

/** Global search query shared by the top app bar and the Notes page. */
@Injectable({ providedIn: 'root' })
export class SearchService {
  private readonly _query = signal('');

  readonly query = this._query.asReadonly();

  setQuery(value: string): void {
    this._query.set(value);
  }

  clear(): void {
    this._query.set('');
  }
}
