import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { seedAuth, renderApp, asMock } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';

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

    // Step 7: Room creation (the Room must propagate to Session
    // Reservation before the step reports it as ready).
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Room A');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(await screen.findByText(/Room A/)).toBeInTheDocument();
    // The Room propagation wait completed, so the waiting message is cleared.
    await waitFor(() => expect(screen.queryByText(/Waiting for the Room to propagate/)).not.toBeInTheDocument());
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Room A' });
  });

  it('keeps a Gym selection on back-navigation', async () => {
    const services = createFakeServices();
    // A restored Subscription so the Gym step has Gyms to list.
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    // Move away and back: the selection is retained (story 45), which is
    // observable because the next step reads the selected Gym from the
    // wizard state.
    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    expect(screen.getByText('Gym: Gym A')).toBeInTheDocument();
  });
});
