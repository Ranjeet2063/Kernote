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
  templateUrl: './verify-email-page.html',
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
