import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { ApiRequestError } from '../../core/api.client';
import { AuthService } from '../../core/auth.service';
import { I18nService } from '../../core/i18n.service';
import { IconComponent } from '../../ui/icon';

type VerifyState = 'loading' | 'success' | 'invalid' | 'error';

/**
 * Landing page for confirmation email links (`/verify-email?token=...`).
 * Confirms the token with the API and refreshes the local session if signed in.
 */
@Component({
  selector: 'app-verify-email-page',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="page-enter mx-auto w-full max-w-lg pt-4 sm:pt-8"
      aria-labelledby="verify-email-title"
    >
      <div class="card rounded-3xl p-6 text-center sm:p-8">
        @switch (state()) {
          @case ('loading') {
            <span class="icon-tile-primary mx-auto size-12">
              <app-icon name="mail" class="size-6" />
            </span>
            <h1 id="verify-email-title" class="mt-4 text-xl font-medium text-on-surface">
              {{ i18n.t('auth.verifyEmailLoadingTitle') }}
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-on-surface-variant">
              {{ i18n.t('auth.verifyEmailLoadingBody') }}
            </p>
          }
          @case ('success') {
            <span class="icon-tile-primary mx-auto size-12">
              <app-icon name="check" class="size-6" />
            </span>
            <h1 id="verify-email-title" class="mt-4 text-xl font-medium text-on-surface">
              {{ i18n.t('auth.verifyEmailSuccessTitle') }}
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-on-surface-variant">
              {{ i18n.t('auth.verifyEmailSuccessBody') }}
            </p>
            <a routerLink="/notes" class="btn btn-primary mt-6">
              {{ i18n.t('auth.verifyEmailGoToNotes') }}
            </a>
          }
          @case ('invalid') {
            <span
              class="mx-auto flex size-12 items-center justify-center rounded-full bg-error-container text-on-error-container"
            >
              <app-icon name="alert" class="size-6" />
            </span>
            <h1 id="verify-email-title" class="mt-4 text-xl font-medium text-on-surface">
              {{ i18n.t('auth.verifyEmailInvalidTitle') }}
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-on-surface-variant">
              {{ i18n.t('auth.verifyEmailInvalidBody') }}
            </p>
            <a routerLink="/notes" class="btn btn-tonal mt-6">
              {{ i18n.t('auth.verifyEmailGoToNotes') }}
            </a>
          }
          @case ('error') {
            <span
              class="mx-auto flex size-12 items-center justify-center rounded-full bg-error-container text-on-error-container"
            >
              <app-icon name="alert" class="size-6" />
            </span>
            <h1 id="verify-email-title" class="mt-4 text-xl font-medium text-on-surface">
              {{ i18n.t('auth.verifyEmailErrorTitle') }}
            </h1>
            <p class="mt-2 text-sm leading-relaxed text-on-surface-variant">
              {{ errorText() }}
            </p>
            <a routerLink="/notes" class="btn btn-tonal mt-6">
              {{ i18n.t('auth.verifyEmailGoToNotes') }}
            </a>
          }
        }
      </div>
    </section>
  `,
})
export class VerifyEmailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  protected readonly state = signal<VerifyState>('loading');
  protected readonly errorText = signal('');

  async ngOnInit(): Promise<void> {
    const token = this.route.snapshot.queryParamMap.get('token')?.trim() ?? '';
    if (!token) {
      this.state.set('invalid');
      return;
    }
    try {
      await this.auth.verifyEmail(token);
      this.state.set('success');
    } catch (error) {
      if (error instanceof ApiRequestError && [400, 404, 422].includes(error.status)) {
        this.state.set('invalid');
      } else {
        this.errorText.set(this.auth.verificationErrorMessage(error));
        this.state.set('error');
      }
    }
  }
}
