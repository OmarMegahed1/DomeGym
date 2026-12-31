import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

// A restored Subscription so the Gym/room steps have something to hang off.
const PRO_SUB: { id: string; subscriptionType: string }[] = [
  { id: 'sub-1', subscriptionType: 'Pro' },
];

async function selectGymA() {
  await userEvent.click(screen.getByRole('button', { name: 'Select' }));
}

describe('Gym, Trainer Profile, and Room', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    window.localStorage.clear();
    seedAuth();
  });

  it('adds a created Gym to the Gyms list and selects it for later steps', async () => {
    const services = createFakeServices();
    const gyms = [{ id: 'gym-1', name: 'Gym A' }];
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    asMock(services.gym.listGyms).mockImplementation(async () => gyms);
    asMock(services.gym.createGym).mockImplementation(async (_subId, request) => {
      const gym = { id: 'gym-c', name: request.name };
      gyms.push(gym);
      return gym;
    });
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Gym name/i), 'Dome Central');
    await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));
    expect(services.gym.createGym).toHaveBeenCalledWith('sub-1', { name: 'Dome Central' });

    // The created Gym is listed under the subscription.
    expect(await screen.findByText(/Dome Central/)).toBeInTheDocument();
    // ...and is the one carried into later steps.
    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    expect(screen.getByText('Gym: Dome Central')).toBeInTheDocument();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('shows an inline capacity error when the Subscription has too many Gyms', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    asMock(services.gym.createGym).mockRejectedValue(
      new ApiError(400, 'This subscription has too many gyms'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Gym name/i), 'Another Gym');
    await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));

    expect(await screen.findByText(/too many gyms/i)).toBeInTheDocument();
    // The failed Gym is not added to the list.
    expect(screen.queryAllByText(/Another Gym/)).toHaveLength(0);
  });

  it('adds the Trainer to the Gym even though the endpoint returns no body, then refetches the Gym list', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    // The real endpoint answers 200 with an empty body.
    asMock(services.gym.addTrainer).mockResolvedValue(undefined);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await selectGymA();

    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    expect(screen.getByText('Gym: Gym A')).toBeInTheDocument();
    expect(screen.getByText('Trainer Profile id: trainer-1')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add Trainer to Gym' }));
    expect(services.gym.addTrainer).toHaveBeenCalledWith('sub-1', 'gym-1', {
      trainerId: 'trainer-1',
    });
    // An empty-body 200 is a success: a success notice, not an error.
    expect(await screen.findByText('Trainer added to the Gym.')).toBeInTheDocument();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    // The no-body success triggers a refetch of the affected list.
    await waitFor(() => expect(asMock(services.gym.listGyms).mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('shows an inline conflict when the Trainer is already assigned to the Gym', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    asMock(services.gym.addTrainer).mockRejectedValue(
      new ApiError(409, 'This trainer is already assigned to this gym'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await selectGymA();

    await userEvent.click(screen.getByRole('button', { name: /7\. Add Trainer to Gym/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add Trainer to Gym' }));
    expect(await screen.findByText(/already assigned to this gym/i)).toBeInTheDocument();
  });

  it('waits for the created Room to appear in the Session Reservation room list before reporting sync', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    asMock(services.gym.createRoom).mockImplementation(async (_gymId, request) => ({
      id: 'room-c',
      name: request.name,
    }));
    // Session Reservation's room read model only receives the Room after
    // the RoomAdded integration event is consumed. The Gym selection
    // load (triggered by selecting the Gym) returns no Rooms; the
    // createRoom propagation wait's first poll hangs until the
    // Room appears.
    const listRoomsMock = asMock(services.session.listRooms);
    let propagate!: () => void;
    const propagated = new Promise<void>((resolve) => {
      propagate = resolve;
    });
    let listRoomsCallCount = 0;
    listRoomsMock.mockImplementation(async () => {
      listRoomsCallCount += 1;
      if (listRoomsCallCount === 2) {
        await propagated;
      }
      return listRoomsCallCount === 1 ? [] : [{ id: 'room-c', name: 'Studio 1' }];
    });
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await selectGymA();

    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Studio 1');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Studio 1' });

    // While the Room is still unpropagated, the wait status is visible
    // (rendered once, by the shell).
    expect(await screen.findByText('Waiting for the Room to propagate to Session Reservation')).toBeInTheDocument();

    propagate();
    // The wait completes once the Room appears in the room list; the wait
    // status is cleared and the Room shows up in the list of the selected Gym.
    expect(await screen.findByText(/Studio 1 \(id: room-c\)/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Waiting for the Room to propagate to Session Reservation')).not.toBeInTheDocument());
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('shows an inline room-limit error when the Gym has reached its Room limit', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    asMock(services.gym.createRoom).mockRejectedValue(
      new ApiError(400, 'This gym has reached its room limit'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await selectGymA();

    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Overflow Room');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(await screen.findByText(/room limit/i)).toBeInTheDocument();
  });

  it('shows an inline error when the Sessions browse search fails', async () => {
    const services = createFakeServices();
    // A restored Subscription so the browse step can list the Gym.
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    renderApp(services);
    await userEvent.click(screen.getByRole('button', { name: /11\. Sessions/ }));
    // Wait for the Gym to appear in the browse select before searching.
    await screen.findByText('Gym A');
    await userEvent.selectOptions(screen.getByLabelText('Gym'), 'gym-1');

    // A failing browse shows the service error inline (story 44).
    asMock(services.session.listSessions).mockRejectedValue(
      new ApiError(500, 'The session list is unavailable'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(
      await screen.findByText('The session list is unavailable'),
    ).toBeInTheDocument();

    // A successful search clears the error and shows the results.
    asMock(services.session.listSessions).mockResolvedValue([
      {
        id: 'session-1',
        name: 'Yoga',
        description: 'desc',
        numParticipants: 0,
        maxParticipants: 10,
        startDateTime: '2026-01-01T10:00',
        endDateTime: '2026-01-01T11:00',
        categories: ['Yoga'],
      },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/Yoga \(participants: 0\/10\)/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
