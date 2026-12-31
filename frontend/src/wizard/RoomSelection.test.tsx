import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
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
});
