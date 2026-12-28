import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
import { setWaitConfig } from '../wizard/wait';
import type { SessionResponse } from '../api/types';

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
    JSON.stringify({ id: 'user-1', firstName: 'T', lastName: 'U', email: 't@e.com', token: 't' }),
  );
}

function sessionOf(over: Partial<SessionResponse> = {}): SessionResponse {
  return {
    id: 'session-1',
    name: 'Yoga class',
    description: 'desc',
    numParticipants: 0,
    maxParticipants: 10,
    startDateTime: '2026-01-01T10:00',
    endDateTime: '2026-01-01T11:00',
    categories: ['Yoga'],
    ...over,
  };
}

// Makes the first call to `mock` hang until `release` is invoked, and
// returns the ids afterwards.
function gateFirstCall(
  mock: ReturnType<typeof vi.fn>,
  ids: string[],
): { release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  mock.mockImplementation(async () => {
    if (++calls === 1) {
      await gate;
    }
    return ids;
  });
  return { release };
}

// Walks the wizard to the Session step (profiles, Subscription, Gym, Room
// are all created or restored from the fakes), leaving a Room selected.
async function goToSessionStep() {
  await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
  expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
  expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
  await userEvent.type(screen.getByLabelText(/Gym name/i), 'Gym A');
  await userEvent.click(screen.getByRole('button', { name: 'Create Gym' }));
  expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
  await userEvent.type(screen.getByLabelText(/Room name/i), 'Room A');
  await userEvent.click(screen.getByRole('button', { name: 'Create Room' }));
  expect(await screen.findByText(/Room A/)).toBeInTheDocument();
  // Move on to the Session step.
  await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
}

async function fillSessionForm(overrides: Record<string, string> = {}) {
  await userEvent.type(screen.getByLabelText('Name'), overrides.name ?? 'Yoga class');
  await userEvent.type(screen.getByLabelText('Description'), overrides.description ?? 'desc');
  const maxInput = screen.getByLabelText('Maximum participants');
  await userEvent.clear(maxInput);
  await userEvent.type(maxInput, overrides.maxParticipants ?? '10');
  await userEvent.type(screen.getByLabelText('Start date-time'), overrides.startDateTime ?? '2026-01-01T10:00');
  await userEvent.type(screen.getByLabelText('End date-time'), overrides.endDateTime ?? '2026-01-01T11:00');
  await userEvent.type(screen.getByLabelText('Categories (comma separated)'), overrides.categories ?? 'Yoga');
}

describe('Participant Profile and Session scheduling', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    seedAuth();
  });

  it('creates a Session in the selected Room with the derived Trainer and displays its details', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    // The Room and the Trainer Profile id are derived from the wizard
    // context (the fake services already expose them).
    expect(services.session.createSession).toHaveBeenCalledWith('room-1', {
      name: 'Yoga class',
      description: 'desc',
      maxParticipants: 10,
      startDateTime: '2026-01-01T10:00',
      endDateTime: '2026-01-01T11:00',
      trainerId: 'trainer-1',
      categories: ['Yoga'],
    });
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
    expect(screen.getByText('Yoga class')).toBeInTheDocument();
    expect(screen.getByText('Description: desc')).toBeInTheDocument();
    expect(screen.getByText('Participants: 0 / 10')).toBeInTheDocument();
    expect(screen.getByText('Start: 2026-01-01T10:00')).toBeInTheDocument();
    expect(screen.getByText('End: 2026-01-01T11:00')).toBeInTheDocument();
    expect(screen.getByText('Categories: Yoga')).toBeInTheDocument();
  });

  it('shows an inline error for an invalid category and does not call the session endpoint', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm({ categories: 'Swimming' });
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    expect(await screen.findByText('Invalid category: Swimming.')).toBeInTheDocument();
    expect(services.session.createSession).not.toHaveBeenCalled();
  });

  it('accepts every category the Session service defines', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm({
      categories: 'Kickboxing,Functional,Zoomba,Pilates,Yoga',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    expect(services.session.createSession).toHaveBeenCalledWith('room-1', expect.objectContaining({
      categories: ['Kickboxing', 'Functional', 'Zoomba', 'Pilates', 'Yoga'],
    }));
  });

  it('shows an inline error when the end date-time is not after the start', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm({ startDateTime: '2026-01-01T11:00', endDateTime: '2026-01-01T10:00' });
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    expect(await screen.findByText('Invalid date and time.')).toBeInTheDocument();
    expect(services.session.createSession).not.toHaveBeenCalled();
  });

  it('waits for the Trainer Profile to propagate before the Session step can be used', async () => {
    const services = createFakeServices();
    const gate = gateFirstCall(asMock(services.session.listTrainerIds), ['trainer-1']);

    renderApp(services);
    // The profile list already returns the Trainer Profile id, but the
    // id must first appear in Session Reservation.
    expect(await screen.findByText('Waiting for the Trainer Profile to sync')).toBeInTheDocument();

    gate.release();
    await waitFor(() =>
      expect(screen.queryByText('Waiting for the Trainer Profile to sync')).not.toBeInTheDocument(),
    );
  });

  it('waits for the Participant Profile to propagate before a reservation can be made', async () => {
    const services = createFakeServices();
    const gate = gateFirstCall(asMock(services.session.listParticipantIds), ['participant-1']);

    renderApp(services);
    // The profile list already returns the Participant Profile id, but
    // the id must first appear in Session Reservation.
    expect(await screen.findByText('Waiting for the Participant Profile to sync')).toBeInTheDocument();

    gate.release();
    await waitFor(() =>
      expect(screen.queryByText('Waiting for the Participant Profile to sync')).not.toBeInTheDocument(),
    );
  });

  it('reserves a spot in a Session and refreshes the Session participant count', async () => {
    const services = createFakeServices();
    const updatedSession = sessionOf({ numParticipants: 1 });
    asMock(services.session.getSession).mockResolvedValue(updatedSession);
    asMock(services.session.listSessions).mockResolvedValue([updatedSession]);
    asMock(services.session.listParticipantSessions).mockResolvedValue([updatedSession]);
    renderApp(services);
    await goToSessionStep();

    // Create the Session.
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();

    // Go to the Reservation step and pick the Session.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    const sessionSelect = screen.getByRole('combobox');
    await userEvent.selectOptions(sessionSelect, 'session-1');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));

    expect(services.session.createReservation).toHaveBeenCalledWith('session-1', {
      participantId: 'participant-1',
    });
    // The reservation endpoint returns no body, so the Session is
    // refetched to refresh the participant count.
    await waitFor(() =>
      expect(asMock(services.session.getSession).mock.calls.length).toBeGreaterThanOrEqual(1),
    );
    expect(await screen.findByText(/Yoga class \(1\/10\)/)).toBeInTheDocument();
    // The reserved Session list now contains the Session.
    expect(await screen.findByText(/Yoga class \(participants: 1\/10\)/)).toBeInTheDocument();
  });

  it('lists the reserved Sessions and cancels a reservation', async () => {
    const services = createFakeServices();
    asMock(services.session.getSession).mockResolvedValue(sessionOf());
    asMock(services.session.listSessions).mockResolvedValue([sessionOf()]);
    asMock(services.session.listParticipantSessions).mockResolvedValue([]);
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    const sessionSelect = screen.getByRole('combobox');
    await userEvent.selectOptions(sessionSelect, 'session-1');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));
    expect(await screen.findByText('Your spot in the Session is reserved.')).toBeInTheDocument();

    // Cancel the reservation.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel reservation' }));
    expect(services.session.cancelReservation).toHaveBeenCalledWith('participant-1', 'session-1');
    expect(await screen.findByText('Your reservation is cancelled.')).toBeInTheDocument();
    // After cancelling, the Session shows the unreserved count and the
    // reserved list is empty.
    expect(await screen.findByText(/Yoga class \(0\/10\)/)).toBeInTheDocument();
    expect(screen.getByText('No reserved sessions yet.')).toBeInTheDocument();
  });

  it('lists the Sessions the Participant already reserved', async () => {
    const services = createFakeServices();
    asMock(services.session.listParticipantSessions).mockResolvedValue([sessionOf()]);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByText(/Yoga class \(participants: 0\/10\)/)).toBeInTheDocument();
  });

  it('browses Gym Sessions with optional date range and category filters', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    await userEvent.click(screen.getByRole('button', { name: /11\. Sessions/ }));
    await userEvent.selectOptions(screen.getByLabelText('Gym'), 'gym-1');
    await userEvent.type(screen.getByLabelText('Start date-time'), '2026-01-01T10:00');
    await userEvent.type(screen.getByLabelText('End date-time'), '2026-01-01T12:00');
    await userEvent.type(screen.getByLabelText('Categories (comma separated)'), 'Yoga');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(services.session.listSessions).toHaveBeenCalledWith('gym-1', {
      startDateTime: '2026-01-01T10:00',
      endDateTime: '2026-01-01T12:00',
      categories: ['Yoga'],
    });
  });
});
