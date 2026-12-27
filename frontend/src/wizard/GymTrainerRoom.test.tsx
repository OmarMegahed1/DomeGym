import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
import { ApiError } from '../api/http';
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
    // Session Reservation's room read model only receives the Room after the
    // RoomAdded integration event is consumed. Keep the first wait poll
    // pending so the Room is guaranteed not to have propagated yet.
    const listRoomsMock = asMock(services.session.listRooms);
    const callsBeforeRoom = listRoomsMock.mock.calls.length;
    let propagate!: () => void;
    const propagated = new Promise<void>((resolve) => {
      propagate = resolve;
    });
    listRoomsMock.mockImplementation(async () => {
      if (listRoomsMock.mock.calls.length === callsBeforeRoom + 1) {
        await propagated;
      }
      return [{ id: 'room-c', name: 'Studio 1' }];
    });
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    await selectGymA();

    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    await userEvent.type(screen.getByLabelText(/Room name/i), 'Studio 1');
    await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(services.gym.createRoom).toHaveBeenCalledWith('gym-1', { name: 'Studio 1' });

    // While the Room is still unpropagated, the wait status is visible and
    // the wait is polling the room list (rendered by the step and the shell).
    expect((await screen.findAllByText('Waiting for the Room to sync')).length).toBeGreaterThan(0);

    propagate();
    // The wait completes once the Room appears in the room list; the wait
    // status is cleared and the Room shows up in the list of the selected Gym.
    expect(await screen.findByText(/Studio 1 \(id: room-c\)/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryAllByText('Waiting for the Room to sync')).toHaveLength(0));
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
});
