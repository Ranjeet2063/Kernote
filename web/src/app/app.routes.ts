import { Routes } from '@angular/router';

import { DuePageComponent } from './features/due/due-page';
import { LabelsPageComponent } from './features/labels/labels-page';
import { NotesPageComponent } from './features/notes/notes-page';
import { RulesPageComponent } from './features/rules/rules-page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'notes' },
  { path: 'notes', component: NotesPageComponent, title: 'Notes — Kerno' },
  { path: 'due', component: DuePageComponent, title: 'Due & reminders — Kerno' },
  { path: 'labels', component: LabelsPageComponent, title: 'Labels — Kerno' },
  { path: 'rules', component: RulesPageComponent, title: 'Automation rules — Kerno' },
  { path: '**', redirectTo: 'notes' },
];
