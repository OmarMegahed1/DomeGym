import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import type { CreateRoomRequest, RoomResponse, SubscriptionResponse } from '../api/types';

// A restored Subscription so the Gym/room steps have something to hang off.
const PRO_SUB: SubscriptionResponse[] = [
  { id: 'sub-1', subscriptionType: 'Pro' },
];

describe('Room deletion', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    window.localStorage.clear();
    seedAuth();
  });

  it('deletes a Room and removes it from the Room list and the Reserving room list', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue(PRO_SUB);
    // The Reserving room read model starts empty; the created Room
    // appears once createRoom has been called (propagation).
    let rooms: RoomResponse[] = [];
    const seenRoomLists: RoomResponse[][] = [];
    asMock(services.session.listRooms).mockImplementation(async () => {
      seenRoomLists.push([...rooms]);
      // Return a copy: the read model is a snapshot of the current state.
      return [...rooms];
    });
    asMock(services.gym.createRoom).mockImplementation(async (_gymId: string, request: CreateRoomRequest) => {
      const room: RoomResponse = { id: 'room-1', name: request.name };
      rooms.push(room);
      return room;
    });
    // Deleting the Room removes it from the Reserving room read model.
    asMock(services.gym.deleteRoom).mockImplementation(async () => {
      rooms = [];
    });

    renderApp(services);

    // Gym step: select the (restored) Gym.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    // Room step: create the Room.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Studio 1');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));

    // The created Room shows up in the Room list.
    expect(await screen.findByText(/Studio 1 \(id: room-1\)/)).toBeInTheDocument();

    // Delete the Room.
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(services.gym.deleteRoom).toHaveBeenCalledWith('gym-1', 'room-1');
    // The Room is removed from the list of the selected Gym.
    await waitFor(() =>
      expect(screen.queryByText(/Studio 1 \(id: room-1\)/)).toBeNull(),
    );
    // The Room list was refetched from the Reserving room list,
    // which no longer contains the Room.
    await waitFor(() => {
      expect(seenRoomLists.length).toBeGreaterThanOrEqual(2);
      expect(seenRoomLists[seenRoomLists.length - 1]).toEqual([]);
    });
  });
});
