import { Routes } from '@angular/router';

import { VerifyEmailPageComponent } from './features/auth/verify-email-page';
import { DuePageComponent } from './features/due/due-page';
import { LabelsPageComponent } from './features/labels/labels-page';
import { NotesPageComponent } from './features/notes/notes-page';
import { RulesPageComponent } from './features/rules/rules-page';
import { SettingsPageComponent } from './features/settings/settings-page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'notes' },
  { path: 'notes', component: NotesPageComponent, title: 'titles.notes' },
  { path: 'due', component: DuePageComponent, title: 'titles.due' },
  { path: 'labels', component: LabelsPageComponent, title: 'titles.labels' },
  { path: 'rules', component: RulesPageComponent, title: 'titles.rules' },
  { path: 'settings', component: SettingsPageComponent, title: 'titles.settings' },
  { path: 'verify-email', component: VerifyEmailPageComponent, title: 'titles.verifyEmail' },
  { path: '**', redirectTo: 'notes' },
];
