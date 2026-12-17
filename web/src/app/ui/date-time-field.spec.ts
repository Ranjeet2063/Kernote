import { TestBed } from '@angular/core/testing';

import { DateTimeFieldComponent } from './date-time-field';

describe('DateTimeFieldComponent', () => {
  it('stays open when the mobile viewport resizes or scrolls while typing a time', async () => {
    await TestBed.configureTestingModule({
      imports: [DateTimeFieldComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(DateTimeFieldComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as { open: () => boolean };
    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

    trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(component.open()).toBe(true);

    const hourInput = fixture.nativeElement.querySelector('.time-input') as HTMLInputElement;
    hourInput.focus();
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(component.open()).toBe(true);
    fixture.destroy();
  });
});
