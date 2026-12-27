import { describe, it, expect, beforeEach } from 'vitest';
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

function seedAuth() {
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

describe('wizard flow', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 500 });
    seedAuth();
  });

  it('loads existing profile ids and creates a Subscription, Gym, and adds a Trainer to the Gym', async () => {
    const services = createFakeServices();
    renderApp(services);

    // Step 1: My Profiles shows the profile ids from GET /users/{id}/profiles.
    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
    expect(screen.getByText(/Trainer Profile: trainer-1/)).toBeInTheDocument();
    expect(screen.getByText(/Participant Profile: participant-1/)).toBeInTheDocument();

    // Step 2: Subscription with type Pro.
    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
    expect(services.gym.createSubscription).toHaveBeenCalledWith({
      subscriptionType: 'Pro',
      adminId: 'admin-1',
    });

    // Step 3: Gym creation.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    await userEvent.type(screen.getByLabelText(/Gym name/i), 'Gym A');
    await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    expect(services.gym.createGym).toHaveBeenCalledWith('sub-1', { name: 'Gym A' });

    // Step 6: Add the Trainer to the Gym.
    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add Trainer to Gym' }));
    expect(services.gym.addTrainer).toHaveBeenCalledWith('sub-1', 'gym-1', {
      trainerId: 'trainer-1',
    });

    // Step 7: Room creation.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Room A');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(await screen.findByText(/Room A/)).toBeInTheDocument();
    // The room-sync wait completed, so the waiting message is cleared.
    expect(screen.queryByText(/Waiting for the Room to sync/)).not.toBeInTheDocument();
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Room A' });
  });
});
