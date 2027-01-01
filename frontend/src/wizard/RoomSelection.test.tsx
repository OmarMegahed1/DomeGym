import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth, fillSessionForm } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import type { RoomResponse } from '../api/types';

describe('Room selection', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    window.localStorage.clear();
    seedAuth();
  });

  it('lists the Rooms of the selected Gym, lets the user select an existing Room, and schedules a Session in it', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockResolvedValue([{ id: 'gym-1', name: 'Gym A' }]);
    // The Gym already has one Room in the Session Reservation room list.
    asMock(services.session.listRooms).mockResolvedValue([
      { id: 'room-9', name: 'Existing Room' },
    ]);
    renderApp(services);

    // Gym step: select the Gym; its Rooms are loaded.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));
    // The selected Gym's Rooms were loaded from the room list endpoint.
    expect(asMock(services.session.listRooms)).toHaveBeenCalledWith('gym-1');

    // Room step: the pre-existing Room is listed and has a Select button.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Existing Room \(id: room-9\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    // The selected Room is indicated in its row.
    expect(await screen.findByText(/Existing Room \(id: room-9\) \(selected\)/)).toBeInTheDocument();

    // Session step: the selected Room is derived; create a Session in it.
    await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
    expect(await screen.findByText(/Room: Existing Room/)).toBeInTheDocument();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(services.session.createSession).toHaveBeenCalledWith('room-9', expect.objectContaining({
      name: 'Yoga class',
      trainerId: 'trainer-1',
    }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
  });

  it('clears the previous Gym’s Rooms and Room selection when switching Gyms, then schedules the Session in the new Gym’s Room', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    // Each Gym has its own Rooms in the Session Reservation read model.
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) =>
      gymId === 'gym-1'
        ? [{ id: 'room-a1', name: 'Alpha Room' }]
        : [{ id: 'room-b1', name: 'Beta Room' }],
    );
    renderApp(services);

    // Select Gym A and pick its Room.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    // The Gym rows are rendered in listGyms order: [Gym A, Gym B].
    let gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[0]);
    expect(asMock(services.session.listRooms)).toHaveBeenCalledWith('gym-1');

    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Alpha Room \(id: room-a1\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));
    expect(await screen.findByText(/Alpha Room \(id: room-a1\) \(selected\)/)).toBeInTheDocument();

    // Switch to Gym B from the Gym step.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[1]);
    expect(asMock(services.session.listRooms)).toHaveBeenCalledWith('gym-2');

    // The Room step now shows only Gym B's Rooms; Gym A's Room and the
    // previous selection are gone.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Beta Room \(id: room-b1\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Alpha Room/)).toBeNull();
    expect(screen.queryByText(/\(selected\)/)).toBeNull();

    // Select Gym B's Room and schedule the Session in it.
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));
    expect(await screen.findByText(/Beta Room \(id: room-b1\) \(selected\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
    expect(await screen.findByText(/Room: Beta Room/)).toBeInTheDocument();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(services.session.createSession).toHaveBeenCalledWith('room-b1', expect.objectContaining({
      name: 'Yoga class',
      trainerId: 'trainer-1',
    }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
  });

  it('ignores a stale Room-list response from a Gym that is no longer selected', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    // Gym A's Room list is held open; Gym B's resolves immediately.
    let resolveGymARooms!: (rooms: RoomResponse[]) => void;
    const gymARooms = new Promise<RoomResponse[]>((resolve) => {
      resolveGymARooms = resolve;
    });
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) => {
      if (gymId === 'gym-1') {
        return gymARooms;
      }
      return [{ id: 'room-b1', name: 'Beta Room' }];
    });
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();

    // Select Gym A (its Room-list request stays pending), then Gym B.
    let gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[0]);
    gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[1]);
    expect(asMock(services.session.listRooms)).toHaveBeenCalledWith('gym-2');

    // Gym A's late response arrives after Gym B became the selected Gym.
    resolveGymARooms([{ id: 'room-a1', name: 'Alpha Room' }]);

    // The Room step shows Gym B's Rooms; the stale Gym A list is discarded.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Beta Room \(id: room-b1\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Alpha Room/)).toBeNull();
  });

  it('does not add a Room to a Gym selected after creation started; the Room stays in its original Gym', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    // Gym A's new Room only appears in the read model after its creation
    // resolves; Gym B already has its own Room.
    let roomPropagated = false;
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) => {
      if (gymId === 'gym-2') {
        return [{ id: 'room-2', name: 'Room Two' }];
      }
      return roomPropagated ? [{ id: 'room-1', name: 'Race Room' }] : [];
    });
    // Hold the Gym A createRoom POST open until after the Gym switch.
    let resolveCreateRoom!: (room: RoomResponse) => void;
    const createRoomGate = new Promise<RoomResponse>((resolve) => {
      resolveCreateRoom = resolve;
    });
    asMock(services.gym.createRoom).mockImplementation(async (gymId: string) => {
      expect(gymId).toBe('gym-1');
      return createRoomGate;
    });
    renderApp(services);

    // Select Gym A and open its Room step (it has no Rooms yet).
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]);
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByRole('heading', { name: 'Room' })).toBeInTheDocument();

    // Start creating the Room in Gym A; the POST is held open.
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Race Room');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    await waitFor(() =>
      expect(asMock(services.gym.createRoom)).toHaveBeenCalledWith('gym-1', { name: 'Race Room' }),
    );

    // Switch to Gym B before the creation resolves and open its Room step.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Select' })[1]);
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Room Two \(id: room-2\)/)).toBeInTheDocument();

    // Let the Gym A creation resolve and its propagation probe succeed.
    roomPropagated = true;
    resolveCreateRoom({ id: 'room-1', name: 'Race Room' });
    await new Promise((resolve) => setTimeout(resolve, 60));

    // Gym B must not show or select the Room created for Gym A.
    expect(screen.queryByText(/Race Room \(id: room-1\)/)).toBeNull();
    expect(screen.queryByText(/\(selected\)/)).toBeNull();
    expect(screen.getByText(/Room Two \(id: room-2\)/)).toBeInTheDocument();

    // Switch back to Gym A: the Room belongs there and is listed on reload.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]);
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Race Room \(id: room-1\)/)).toBeInTheDocument();
  });

  it('never lists a syncing Room under a Gym selected mid-sync', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    // Gym A's initial Room load is empty; its propagation probe is then held
    // open (the Room is "syncing"). Gym B already has its own Room.
    let gym1RoomCalls = 0;
    let resolveSync!: (rooms: RoomResponse[]) => void;
    const syncGate = new Promise<RoomResponse[]>((resolve) => {
      resolveSync = resolve;
    });
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) => {
      if (gymId === 'gym-2') {
        return [{ id: 'room-2', name: 'Room Two' }];
      }
      gym1RoomCalls += 1;
      if (gym1RoomCalls === 1) {
        return [];
      }
      return syncGate;
    });
    renderApp(services);

    // Gym A -> Room step; create a Room (POST resolves immediately, the
    // optimistic row shows) and its propagation probe stays pending.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]);
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Sync Room');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(await screen.findByText(/Sync Room \(id: room-1\)/)).toBeInTheDocument();
    expect(
      await screen.findByText('Waiting for the Room to propagate to Session Reservation'),
    ).toBeInTheDocument();

    // Switch to Gym B while Gym A's Room is still syncing.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Select' })[1]);
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Room Two \(id: room-2\)/)).toBeInTheDocument();

    // The syncing Gym A Room must not be rendered under Gym B.
    expect(screen.queryByText(/Sync Room \(id: room-1\)/)).toBeNull();
    expect(screen.queryByText(/\(selected\)/)).toBeNull();

    // Let Gym A's sync finish; its post-success Gym A refresh is discarded
    // because the selected Gym is now B, so the Room still does not leak in.
    resolveSync([{ id: 'room-1', name: 'Sync Room' }]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByText(/Sync Room \(id: room-1\)/)).toBeNull();
    expect(screen.getByText(/Room Two \(id: room-2\)/)).toBeInTheDocument();
  });
});
