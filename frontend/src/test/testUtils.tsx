import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { Shell } from '../components/App';
import { ServicesProvider } from '../services';
import { WizardProvider } from '../wizard/WizardContext';
import type { FakeServices } from './fakes';

// Renders the app with the injected fake services behind the auth and
// wizard providers — the shared harness for the step-wizard feature tests.
export function renderApp(services: FakeServices) {
  return render(
    <ServicesProvider services={services}>
      <AuthProvider>
        <WizardProvider>
          <Shell />
        </WizardProvider>
      </AuthProvider>
    </ServicesProvider>,
  );
}

// Seeds the stored JWT so the wizard restores the signed-in user's profiles.
export function seedAuth(): void {
  window.localStorage.setItem(
    'domegym.auth',
    JSON.stringify({
      id: 'user-1',
      firstName: 'Test',
      lastName: 'User',
      email: 'test@example.com',
      token: 'token-1',
    }),
  );
}

// Narrows a fake service method to the mock interface so a test can
// override its behavior and assert on the calls crossing the seam.
export function asMock(fn: unknown): ReturnType<typeof vi.fn> {
  return fn as ReturnType<typeof vi.fn>;
}

// Walks the wizard to the Session step (profiles, Subscription, Gym, and
// Room are all created or restored from the fakes), leaving a Room selected.
export async function goToSessionStep(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
  expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
  expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
  await userEvent.type(screen.getByLabelText(/Gym name/i), 'Gym A');
  await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));
  expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
  await userEvent.type(screen.getByLabelText(/Room name/i), 'Room A');
  await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
  expect(await screen.findByText(/Room A/)).toBeInTheDocument();
  // Move on to the Session step.
  await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
}

// Fills the Session form with defaults (or the given overrides).
export async function fillSessionForm(overrides: Record<string, string> = {}): Promise<void> {
  await userEvent.type(screen.getByLabelText('Name'), overrides.name ?? 'Yoga class');
  await userEvent.type(screen.getByLabelText('Description'), overrides.description ?? 'desc');
  const maxInput = screen.getByLabelText('Maximum participants');
  await userEvent.clear(maxInput);
  await userEvent.type(maxInput, overrides.maxParticipants ?? '10');
  await userEvent.type(screen.getByLabelText('Start date-time'), overrides.startDateTime ?? '2026-01-01T10:00');
  await userEvent.type(screen.getByLabelText('End date-time'), overrides.endDateTime ?? '2026-01-01T11:00');
  await userEvent.type(screen.getByLabelText('Categories (comma separated)'), overrides.categories ?? 'Yoga');
}
