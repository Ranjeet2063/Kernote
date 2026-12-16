import { Injectable, signal } from '@angular/core';

import type { Item, ItemWrite } from './api.models';

export type EditorState =
  { mode: 'new'; prefill?: Partial<ItemWrite> } | { mode: 'edit'; item: Item };

/** Opens the single global item editor from any view. */
@Injectable({ providedIn: 'root' })
export class ItemEditorService {
  readonly state = signal<EditorState | null>(null);

  openNew(prefill: Partial<ItemWrite> = {}): void {
    this.state.set({ mode: 'new', prefill });
  }

  openEdit(item: Item): void {
    this.state.set({ mode: 'edit', item: structuredClone(item) });
  }

  close(): void {
    this.state.set(null);
  }
}
