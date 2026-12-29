import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

describe('cross-service wait timeout', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    seedAuth();
  });

  it('reports a propagation timeout when the created Room never shows up in the Session Reservation room list', async () => {
    const services = createFakeServices();
    // The Room never propagates to Session Reservation's room read model:
    // every poll of the room list fails.
    asMock(services.session.listRooms).mockImplementation(
      async () => {
        throw new ApiError(500, 'room list unavailable');
      },
    );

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

    expect(await screen.findByText(/Propagation timed out/)).toBeInTheDocument();
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Room A' });
  });
});
