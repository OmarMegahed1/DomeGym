import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
import { ApiError } from '../api/http';
import { setWaitConfig } from '../wizard/wait';

function renderApp(services: FakeServices) {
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

function asMock(fn: unknown): ReturnType<typeof vi.fn> {
  return fn as ReturnType<typeof vi.fn>;
}

function seedAuth() {
  window.localStorage.setItem(
    'domegym.auth',
    JSON.stringify({ id: 'user-1', firstName: 'T', lastName: 'U', email: 't@e.com', token: 't' }),
  );
}

describe('resume and inline errors', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 500 });
    seedAuth();
  });

  it('restores an existing Subscription instead of creating a duplicate', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
    expect(asMock(services.gym.createSubscription)).not.toHaveBeenCalled();
  });

  it('shows an inline error when subscription creation fails', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(409, 'Already has a Subscription'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    expect(await screen.findByText('Already has a Subscription')).toBeInTheDocument();
  });
});
