import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular/lazy';
import { errorText } from '../../core/media';
import { DataService } from '../../core/services/data.service';

@Component({
  selector: 'app-register',
  templateUrl: './register.page.html',
  imports: [IonicModule, ReactiveFormsModule, RouterLink],
})
export class RegisterPage {
  private readonly data = inject(DataService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  readonly errorMessage = signal('');
  readonly saving = signal(false);

  readonly form = this.formBuilder.nonNullable.group({
    displayName: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.required, Validators.pattern(/^[0-9 +]{7,15}$/)]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    consent: [false, Validators.requiredTrue],
  });

  async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage.set('Revisa los datos y acepta el tratamiento de datos personales.');
      return;
    }
    this.saving.set(true);
    this.errorMessage.set('');
    try {
      const { displayName, email, phone, password } = this.form.getRawValue();
      // RF-01: la cuenta queda sin rol ni sede hasta que el super administrador se los asigne.
      await this.data.createUser({
        displayName,
        email,
        phone,
        password,
        role: null,
        tenantId: null,
        active: true,
      });
      await this.router.navigate(['/ingreso'], { queryParams: { registrado: 1 } });
    } catch (error) {
      this.errorMessage.set(errorText(error));
    } finally {
      this.saving.set(false);
    }
  }
}
