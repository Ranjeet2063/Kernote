import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import { AuthService, type AuthMode } from '../../core/auth.service';
import { I18nService } from '../../core/i18n.service';
import { SyncService } from '../../core/sync.service';
import { IconComponent } from '../../ui/icon';
import { OVERLAY_EXIT_MS, exitDelay } from '../../ui/motion';

/**
 * Optional account dialog: sign in / create account form for guests, or the
 * account summary with sign out when authenticated.
 */
@Component({
  selector: 'app-auth-dialog',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-scrim sm:items-center sm:p-4"
      [class.backdrop-enter]="!closing()"
      [class.backdrop-exit]="closing()"
      (click)="onBackdrop($event)"
    >
      <section
        #dialogPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
        class="flex max-h-[92dvh] w-full flex-col rounded-t-[28px] bg-surface-lowest elevation-3 sm:max-w-md sm:rounded-[28px]"
        [class.dialog-enter]="!closing()"
        [class.dialog-exit]="closing()"
        (click)="$event.stopPropagation()"
      >
        <header class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 id="auth-dialog-title" class="text-xl font-medium text-on-surface">
            {{ showAccount() ? i18n.t('auth.accountTitle') : i18n.t('auth.title') }}
          </h2>
          <button
            type="button"
            class="icon-btn -mr-2"
            [attr.aria-label]="i18n.t('auth.close')"
            (click)="close()"
          >
            <app-icon name="close" class="size-5" />
          </button>
        </header>

        @if (showAccount()) {
          @let user = auth.user();
          <div class="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
            <div class="flex flex-col items-center text-center">
              <span
                class="flex size-16 items-center justify-center rounded-full bg-primary-container text-xl font-semibold text-on-primary-container"
                aria-hidden="true"
              >
                {{ initials() }}
              </span>
              @if (user?.name) {
                <p class="mt-3 text-base font-medium text-on-surface">{{ user?.name }}</p>
              }
              <p class="mt-0.5 text-sm break-all text-on-surface-variant">{{ user?.email }}</p>
              @if (user?.email_verified) {
                <p
                  class="mt-3 inline-flex items-center gap-1.5 rounded-full bg-secondary-container px-3 py-1 text-xs font-medium text-on-secondary-container"
                >
                  <app-icon name="check" class="size-3.5" />
                  {{ i18n.t('auth.emailVerified') }}
                </p>
              } @else {
                <div
                  class="mt-4 w-full rounded-2xl bg-secondary-container px-3.5 py-3 text-left text-on-secondary-container"
                >
                  <p class="text-sm font-medium">{{ i18n.t('auth.emailNotVerifiedTitle') }}</p>
                  <p class="mt-1 text-xs leading-relaxed">
                    {{ i18n.t('auth.emailNotVerifiedBody') }}
                  </p>
                  <button
                    type="button"
                    class="btn btn-tonal mt-3 w-full"
                    [disabled]="resending()"
                    (click)="resendVerification()"
                  >
                    <app-icon name="mail" class="size-4" />
                    {{
                      resending()
                        ? i18n.t('auth.resendingVerification')
                        : i18n.t('auth.resendVerification')
                    }}
                  </button>
                  @if (resendNotice()) {
                    <p
                      class="mt-2 text-xs font-medium"
                      [class.text-error]="resendFailed()"
                      [attr.role]="resendFailed() ? 'alert' : 'status'"
                    >
                      {{ resendNotice() }}
                    </p>
                  }
                </div>
              }
            </div>

            @if (error()) {
              <p
                role="alert"
                class="mt-4 rounded-2xl bg-error-container px-3.5 py-2.5 text-sm font-medium text-on-error-container"
              >
                {{ error() }}
              </p>
            }

            <div class="mt-6 flex flex-col gap-2">
              <button
                type="button"
                data-autofocus
                class="btn btn-primary w-full"
                [disabled]="signingOut()"
                (click)="signOut()"
              >
                <app-icon name="logout" class="size-4" />
                {{ signingOut() ? i18n.t('auth.signingOut') : i18n.t('auth.signOut') }}
              </button>
              <button type="button" class="btn btn-ghost w-full" (click)="close()">
                {{ i18n.t('common.close') }}
              </button>
            </div>
          </div>
        } @else {
          <div class="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
            <p class="text-sm leading-relaxed text-on-surface-variant">
              {{ i18n.t('auth.optionalHint') }}
            </p>

            <div
              class="mt-4 grid grid-cols-2 gap-1 rounded-full bg-surface-container p-1"
              role="tablist"
              [attr.aria-label]="i18n.t('auth.title')"
            >
              <button
                type="button"
                role="tab"
                class="min-h-10 cursor-pointer rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                [class.bg-surface-lowest]="mode() === 'login'"
                [class.text-primary]="mode() === 'login'"
                [class.elevation-1]="mode() === 'login'"
                [class.text-on-surface-variant]="mode() !== 'login'"
                [attr.aria-selected]="mode() === 'login'"
                (click)="setMode('login')"
              >
                {{ i18n.t('auth.signIn') }}
              </button>
              <button
                type="button"
                role="tab"
                class="min-h-10 cursor-pointer rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                [class.bg-surface-lowest]="mode() === 'register'"
                [class.text-primary]="mode() === 'register'"
                [class.elevation-1]="mode() === 'register'"
                [class.text-on-surface-variant]="mode() !== 'register'"
                [attr.aria-selected]="mode() === 'register'"
                (click)="setMode('register')"
              >
                {{ i18n.t('auth.createAccount') }}
              </button>
            </div>

            <form class="mt-4" novalidate (submit)="submit($event)">
              <div class="collapse" [class.collapse-open]="mode() === 'register'">
                <div>
                  <div class="pb-3.5">
                    <div>
                      <label for="auth-name" class="label-text">{{
                        i18n.t('auth.nameLabel')
                      }}</label>
                      <input
                        id="auth-name"
                        type="text"
                        class="field"
                        maxlength="80"
                        autocomplete="name"
                        [placeholder]="i18n.t('auth.namePlaceholder')"
                        [value]="name()"
                        (input)="setName($event)"
                      />
                    </div>
                  </div>
                </div>
              </div>
              <div>
                <label for="auth-email" class="label-text">{{ i18n.t('auth.emailLabel') }}</label>
                <input
                  id="auth-email"
                  data-autofocus
                  type="email"
                  class="field"
                  autocomplete="email"
                  inputmode="email"
                  [placeholder]="i18n.t('auth.emailPlaceholder')"
                  [value]="email()"
                  (input)="setEmail($event)"
                />
              </div>
              <div class="mt-3.5">
                <label for="auth-password" class="label-text">
                  {{ i18n.t('auth.passwordLabel') }}
                </label>
                <div class="relative">
                  <input
                    id="auth-password"
                    [type]="showPassword() ? 'text' : 'password'"
                    class="field pr-12"
                    [attr.autocomplete]="mode() === 'login' ? 'current-password' : 'new-password'"
                    [placeholder]="
                      mode() === 'login'
                        ? i18n.t('auth.passwordPlaceholderSignIn')
                        : i18n.t('auth.passwordPlaceholderRegister')
                    "
                    [value]="password()"
                    (input)="setPassword($event)"
                  />
                  <button
                    type="button"
                    class="icon-btn absolute top-1/2 right-1 -translate-y-1/2"
                    [attr.aria-label]="
                      showPassword() ? i18n.t('auth.hidePassword') : i18n.t('auth.showPassword')
                    "
                    [attr.title]="
                      showPassword() ? i18n.t('auth.hidePassword') : i18n.t('auth.showPassword')
                    "
                    [attr.aria-pressed]="showPassword()"
                    (click)="togglePasswordVisibility()"
                  >
                    <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" class="size-5" />
                  </button>
                </div>
              </div>

              <div class="collapse" [class.collapse-open]="mode() === 'register'">
                <div>
                  <div class="pt-3.5">
                    <div>
                      <label for="auth-confirm-password" class="label-text">
                        {{ i18n.t('auth.confirmPasswordLabel') }}
                      </label>
                      <div class="relative">
                        <input
                          id="auth-confirm-password"
                          [type]="showConfirmPassword() ? 'text' : 'password'"
                          class="field pr-12"
                          autocomplete="new-password"
                          [disabled]="mode() !== 'register'"
                          [placeholder]="i18n.t('auth.confirmPasswordPlaceholder')"
                          [value]="confirmPassword()"
                          (input)="setConfirmPassword($event)"
                        />
                        <button
                          type="button"
                          class="icon-btn absolute top-1/2 right-1 -translate-y-1/2"
                          [attr.aria-label]="
                            showConfirmPassword()
                              ? i18n.t('auth.hideRepeatPassword')
                              : i18n.t('auth.showRepeatPassword')
                          "
                          [attr.title]="
                            showConfirmPassword()
                              ? i18n.t('auth.hideRepeatPassword')
                              : i18n.t('auth.showRepeatPassword')
                          "
                          [attr.aria-pressed]="showConfirmPassword()"
                          [disabled]="mode() !== 'register'"
                          (click)="toggleConfirmPasswordVisibility()"
                        >
                          <app-icon
                            [name]="showConfirmPassword() ? 'eye-off' : 'eye'"
                            class="size-5"
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="collapse" [class.collapse-open]="!!error()">
                <div>
                  <div class="pt-3.5">
                    <p
                      role="alert"
                      class="rounded-2xl bg-error-container px-3.5 py-2.5 text-sm font-medium text-on-error-container"
                    >
                      {{ error() }}
                    </p>
                  </div>
                </div>
              </div>

              <button type="submit" class="btn btn-primary mt-3.5 w-full" [disabled]="submitting()">
                <app-icon name="user" class="size-4" />
                {{
                  submitting()
                    ? i18n.t('auth.submitting')
                    : mode() === 'login'
                      ? i18n.t('auth.submitSignIn')
                      : i18n.t('auth.submitRegister')
                }}
              </button>
            </form>
          </div>
        }
      </section>
    </div>
  `,
})
export class AuthDialogComponent implements OnInit, AfterViewInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  private readonly sync = inject(SyncService);
  private readonly dialogPanel = viewChild<ElementRef<HTMLElement>>('dialogPanel');

  protected readonly mode = computed<AuthMode>(() => this.auth.dialogMode());
  protected readonly name = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly confirmPassword = signal('');
  protected readonly showPassword = signal(false);
  protected readonly showConfirmPassword = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly signingOut = signal(false);
  protected readonly resending = signal(false);
  protected readonly resendNotice = signal<string | null>(null);
  protected readonly resendFailed = signal(false);
  protected readonly closing = signal(false);

  private readonly closingContent = signal<'guest' | 'account' | null>(null);
  protected readonly showAccount = computed(() => {
    const locked = this.closingContent();
    if (locked === 'account') return true;
    if (locked === 'guest') return false;
    return this.auth.isAuthenticated();
  });

  protected readonly initials = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    const source = (user.name?.trim() || user.email.trim()).trim();
    const parts = source.split(/\s+/).filter(Boolean);
    const letters =
      parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : source.slice(0, 2).toUpperCase();
    return letters.toUpperCase();
  });

  private previousBodyOverflow: string | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    if (typeof document !== 'undefined') {
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngAfterViewInit(): void {
    this.focusTimer = setTimeout(() => {
      const root = this.dialogPanel()?.nativeElement;
      root?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }, 0);
  }

  ngOnDestroy(): void {
    if (this.focusTimer !== null) clearTimeout(this.focusTimer);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    if (typeof document !== 'undefined' && this.previousBodyOverflow !== null) {
      document.body.style.overflow = this.previousBodyOverflow;
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.submitting() && !this.signingOut()) this.close();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.submitting() && !this.signingOut()) {
      this.close();
    }
  }

  protected close(): void {
    if (this.closing()) return;
    this.closing.set(true);
    const action = () => this.auth.closeDialog();
    const delay = exitDelay(OVERLAY_EXIT_MS);
    if (delay === 0) {
      action();
      return;
    }
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      action();
    }, delay);
  }

  protected setMode(mode: AuthMode): void {
    this.auth.setDialogMode(mode);
    this.error.set(null);
    this.resendNotice.set(null);
    this.password.set('');
    this.confirmPassword.set('');
    this.showPassword.set(false);
    this.showConfirmPassword.set(false);
  }

  protected togglePasswordVisibility(): void {
    this.showPassword.update((visible) => !visible);
  }

  protected toggleConfirmPasswordVisibility(): void {
    this.showConfirmPassword.update((visible) => !visible);
  }

  protected setName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
    if (this.error()) this.error.set(null);
  }

  protected setEmail(event: Event): void {
    this.email.set((event.target as HTMLInputElement).value);
    if (this.error()) this.error.set(null);
  }

  protected setPassword(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
    if (this.error()) this.error.set(null);
  }

  protected setConfirmPassword(event: Event): void {
    this.confirmPassword.set((event.target as HTMLInputElement).value);
    if (this.error()) this.error.set(null);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) return;
    this.error.set(null);
    const email = this.email().trim();
    const password = this.password();
    const mode = this.mode();

    if (!email) {
      this.error.set(this.i18n.t('auth.errorEmailRequired'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.error.set(this.i18n.t('auth.errorEmailInvalid'));
      return;
    }
    if (mode === 'register') {
      if (password.length < 8) {
        this.error.set(this.i18n.t('auth.errorPasswordShort'));
        return;
      }
      const confirmPassword = this.confirmPassword();
      if (!confirmPassword) {
        this.error.set(this.i18n.t('auth.errorConfirmPasswordRequired'));
        return;
      }
      if (confirmPassword !== password) {
        this.error.set(this.i18n.t('auth.errorPasswordMismatch'));
        return;
      }
    } else if (!password) {
      this.error.set(this.i18n.t('auth.errorPasswordRequired'));
      return;
    }

    this.submitting.set(true);
    try {
      if (mode === 'register') {
        await this.auth.register({
          email,
          password,
          name: this.name().trim() || null,
        });
        // Keep the dialog open on the account view so the pending email
        // confirmation notice (and resend action) is immediately visible.
        this.resendNotice.set(null);
        this.resendFailed.set(false);
        this.password.set('');
        this.confirmPassword.set('');
        this.showPassword.set(false);
        this.showConfirmPassword.set(false);
      } else {
        await this.auth.login({ email, password });
        this.closingContent.set('guest');
        this.close();
      }
    } catch (error) {
      this.error.set(this.auth.errorMessage(error));
    } finally {
      if (!this.closing()) this.submitting.set(false);
    }
  }

  protected async resendVerification(): Promise<void> {
    if (this.resending()) return;
    this.resendNotice.set(null);
    this.resending.set(true);
    try {
      await this.auth.resendVerification();
      this.resendFailed.set(false);
      this.resendNotice.set(this.i18n.t('auth.verificationResent'));
    } catch (error) {
      this.resendFailed.set(true);
      this.resendNotice.set(this.auth.errorMessage(error));
    } finally {
      this.resending.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    if (this.signingOut()) return;
    this.error.set(null);
    this.signingOut.set(true);
    try {
      if (this.sync.pendingCount() > 0) {
        await this.sync.syncNow();
        const remaining = this.sync.pendingCount();
        if (remaining > 0) {
          this.error.set(this.i18n.t('auth.errorSignOutPending', { count: remaining }));
          return;
        }
      }
      await this.auth.logout();
      this.closingContent.set('account');
      this.close();
    } catch (error) {
      this.error.set(this.auth.errorMessage(error));
    } finally {
      if (!this.closing()) this.signingOut.set(false);
    }
  }
}
