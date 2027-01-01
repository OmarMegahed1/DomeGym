import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeServices } from '../test/fakes';
import {
  renderApp,
  asMock,
  seedAuth,
  goToSessionStep,
  fillSessionForm,
  browseSession,
} from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

// Regression coverage for issue #11: the global wizard.error banner must not
// survive a later successful action on the same step, while an older
// in-flight success must not erase a newer error and a pending propagation
// Retry banner must survive unrelated actions. All behavior is driven through
// the fake API-client seam.

describe('Global error lifecycle', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 400 });
    window.localStorage.clear();
    seedAuth();
  });

  it('clears a stale server error when a different Profile creation succeeds', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    // No profiles yet, so the create buttons call the API rather than taking
    // the "already exists" branch.
    asMock(services.user.listProfiles).mockResolvedValue({});
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await screen.findByRole('button', { name: 'Create Admin Profile' });

    asMock(services.user.createAdminProfile).mockRejectedValueOnce(
      new ApiError(500, 'Admin boom'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    expect(await screen.findByText('Admin boom')).toBeInTheDocument();

    // A different Profile kind succeeds without navigating.
    asMock(services.user.listProfiles).mockResolvedValue({ trainerId: 'trainer-1' });
    asMock(services.user.createTrainerProfile).mockResolvedValueOnce({ id: 'trainer-1' });
    await userEvent.click(screen.getByRole('button', { name: 'Create Trainer Profile' }));

    expect(await screen.findByText(/Trainer Profile: trainer-1/)).toBeInTheDocument();
    expect(screen.queryByText('Admin boom')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('clears a stale Gym capacity error when Create Gym is retried successfully', async () => {
    const services = createFakeServices();
    const gyms = [{ id: 'gym-1', name: 'Gym A' }];
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockImplementation(async () => gyms);
    asMock(services.gym.createGym).mockImplementation(
      async (_subscriptionId: string, request: { name: string }) => {
        const gym = { id: 'gym-2', name: request.name };
        gyms.push(gym);
        return gym;
      },
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Gym name/i), 'Overflow Gym');
    asMock(services.gym.createGym).mockRejectedValueOnce(
      new ApiError(400, 'This subscription has too many gyms'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));
    expect(await screen.findByText(/too many gyms/i)).toBeInTheDocument();

    // Correct and retry: the next attempt dismisses the stale error and the
    // successful refetch renders the new Gym.
    await userEvent.clear(screen.getByLabelText(/Gym name/i));
    await userEvent.type(screen.getByLabelText(/Gym name/i), 'Gym B');
    await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));

    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    expect(screen.queryByText(/too many gyms/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not let an older Profile success erase a newer attempt error', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    let adminCreated = false;
    asMock(services.user.listProfiles).mockImplementation(async () =>
      adminCreated ? { adminId: 'admin-1' } : {},
    );
    // The Admin attempt stays in flight while the Trainer attempt fails.
    let resolveAdmin!: (value: { id: string }) => void;
    asMock(services.user.createAdminProfile).mockImplementation(
      () =>
        new Promise<{ id: string }>((resolve) => {
          resolveAdmin = resolve;
        }),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await screen.findByRole('button', { name: 'Create Admin Profile' });
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));

    asMock(services.user.createTrainerProfile).mockRejectedValueOnce(
      new ApiError(500, 'Trainer boom'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Trainer Profile' }));
    expect(await screen.findByText('Trainer boom')).toBeInTheDocument();

    // The older Admin attempt resolves successfully afterwards.
    adminCreated = true;
    resolveAdmin({ id: 'admin-1' });
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();

    // The newer Trainer failure must survive the older success.
    expect(screen.getByText('Trainer boom')).toBeInTheDocument();
  });

  it('keeps a pending propagation Retry banner when an unrelated action succeeds', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    renderApp(services);

    // Select Gym A so the Room step has a Gym context.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    // Force the created Room to never appear in the Session Reservation list,
    // producing the Room propagation timeout + Retry banner.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Studio 1');
    asMock(services.session.listRooms).mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByText(/Propagation timed out/)).toBeInTheDocument();

    // Move to Add Trainer and complete an unrelated successful action.
    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add Trainer to Gym' }));
    expect(await screen.findByText('Trainer added to the Gym.')).toBeInTheDocument();

    // The Room Retry banner is still pending.
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByText(/Propagation timed out/)).toBeInTheDocument();
  });

  it('clears a stale Cancel error when cancelling the reservation is retried', async () => {
    const services = createFakeServices();
    const session = browseSession({ name: 'Yoga class' });
    asMock(services.session.getSession).mockResolvedValue(session);
    asMock(services.session.listSessions).mockResolvedValue([session]);
    asMock(services.session.listParticipantSessions).mockResolvedValue([]);
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    await userEvent.selectOptions(screen.getByRole('combobox'), 'session-1');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));
    expect(await screen.findByText('Your spot in the Session is reserved.')).toBeInTheDocument();

    asMock(services.session.cancelReservation).mockRejectedValueOnce(
      new ApiError(500, 'Cancel boom'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel reservation' }));
    expect(await screen.findByText('Cancel boom')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel reservation' }));
    expect(await screen.findByText('Your reservation is cancelled.')).toBeInTheDocument();
    expect(screen.queryByText('Cancel boom')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // The post-cancel refetch ran without throwing.
    await waitFor(() =>
      expect(asMock(services.session.getSession).mock.calls.length).toBeGreaterThan(0),
    );
  });

  it('clears a stale Subscription error when creation is retried successfully', async () => {
    const services = createFakeServices();
    renderApp(services);

    // Wait for the restored Admin Profile id before submitting a Subscription.
    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));

    asMock(services.gym.createSubscription).mockRejectedValueOnce(
      new ApiError(500, 'Sub boom'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    expect(await screen.findByText('Sub boom')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(
      await screen.findByText(/Subscription created: id=sub-1, type=Pro/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Sub boom')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('clears a stale Add-Trainer conflict when the action is retried successfully', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    expect(await screen.findByText(/Trainer Profile id: trainer-1/)).toBeInTheDocument();

    asMock(services.gym.addTrainer).mockRejectedValueOnce(
      new ApiError(409, 'Trainer already added to gym'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add Trainer to Gym' }));
    expect(await screen.findByText(/Trainer already added/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add Trainer to Gym' }));

    expect(await screen.findByText('Trainer added to the Gym.')).toBeInTheDocument();
    expect(screen.queryByText(/Trainer already added/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('clears a stale Room-limit error when Room creation is retried successfully', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    // First create fails; the retry creates room-c.
    asMock(services.gym.createRoom)
      .mockRejectedValueOnce(new ApiError(400, 'This gym has reached its room limit'))
      .mockImplementation(async (_gymId: string, request: { name: string }) => ({
        id: 'room-c',
        name: request.name,
      }));
    // The Gym-selection room load (call 1) is empty; every later read (the
    // propagation poll and the post-create refetch) sees the new Room.
    let roomReadCount = 0;
    asMock(services.session.listRooms).mockImplementation(async () => {
      roomReadCount += 1;
      return roomReadCount === 1 ? [] : [{ id: 'room-c', name: 'Studio 1' }];
    });
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Studio 1');

    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(await screen.findByText(/room limit/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));

    expect(await screen.findByText(/Studio 1 \(id: room-c\)/)).toBeInTheDocument();
    expect(screen.queryByText(/room limit/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
