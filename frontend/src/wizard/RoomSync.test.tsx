import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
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

describe('cross-service wait timeout', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    window.localStorage.setItem(
      'domegym.auth',
      JSON.stringify({ id: 'user-1', firstName: 'T', lastName: 'U', email: 't@e.com', token: 't' }),
    );
  });

  it('reports a propagation timeout when the created Room never shows up in the Session Reservation room list', async () => {
    const services = createFakeServices();
    (services.session.listRooms as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await screen.findByText(/Admin Profile: admin-1/);
    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    await screen.findByText(/Subscription created/);
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    await userEvent.type(screen.getByLabelText(/Gym name/i), 'Gym A');
    await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));
    await screen.findByText(/Gym A/);
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Room A');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));

    expect((await screen.findAllByText(/Propagation timed out/)).length).toBeGreaterThan(0);
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Room A' });
  });
});
