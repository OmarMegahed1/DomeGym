import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
import { setWaitConfig } from '../wizard/wait';
import type { CreateRoomRequest, RoomResponse, SubscriptionResponse } from '../api/types';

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

function asMock(fn: unknown): ReturnType<typeof vi.fn> {
  return fn as ReturnType<typeof vi.fn>;
}

function seedAuth() {
  window.localStorage.setItem(
    'domegym.auth',
    JSON.stringify({ id: 'user-1', firstName: 'Test', lastName: 'User', email: 'test@example.com', token: 'token-1' }),
  );
}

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
    asMock(services.gym.createRoom).mockImplementation(async (_gymId: string, request: CreateRoomRequest) => ({
      id: 'room-1',
      name: request.name,
    }));
    // The Reserving room read model starts with the Room.
    let rooms: RoomResponse[] = [{ id: 'room-1', name: 'Studio 1' }];
    const seenRoomLists: RoomResponse[][] = [];
    asMock(services.session.listRooms).mockImplementation(async () => {
      seenRoomLists.push(rooms);
      return rooms;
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
