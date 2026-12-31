import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

// Drives the wizard from a fresh sign-in to the Room step with a
// Subscription and Gym already created, then submits a Room named
// "Room A". The room-list probe behaviour is configured per test.
async function createRoomThroughWizard(): Promise<void> {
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
}

describe('cross-service Room wait', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    seedAuth();
  });

  it('reports a propagation timeout when the created Room never shows up in the Session Reservation room list', async () => {
    const services = createFakeServices();
    // The Room never propagates to Session Reservation's room read
    // model: the room list answers 200 but never contains the Room.
    asMock(services.session.listRooms).mockResolvedValue([]);

    renderApp(services);
    await createRoomThroughWizard();

    expect(await screen.findByText(/Propagation timed out/)).toBeInTheDocument();
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Room A' });
  });

  it('surfaces a persistent room list service error instead of burning the timeout', async () => {
    const services = createFakeServices();
    // A 5xx is a real failure of the read, not "not yet": only the
    // expected 404 (record absent until propagated) keeps the wait
    // polling. A broken downstream read must surface immediately.
    asMock(services.session.listRooms).mockImplementation(async () => {
      throw new ApiError(500, 'room list broken');
    });

    renderApp(services);
    await createRoomThroughWizard();

    expect(await screen.findByText('room list broken')).toBeInTheDocument();
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
  });

  it('surfaces an unexpected room list read failure instead of burning the timeout', async () => {
    const services = createFakeServices();
    // A non-API failure (a bug in the probe itself) is also a real
    // failure and must surface, not be swallowed as "not yet".
    asMock(services.session.listRooms).mockImplementation(async () => {
      throw new Error('room list exploded');
    });

    renderApp(services);
    await createRoomThroughWizard();

    expect(await screen.findByText('room list exploded')).toBeInTheDocument();
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
  });
});
