import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth, goToSessionStep, fillSessionForm } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';

describe('Reservation session selection', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    window.localStorage.clear();
    seedAuth();
  });

  it('preselects the just-created Session, retains the choice across back/forward navigation, and reserves it', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();

    // The Session just scheduled is preselected for Reserving (the wizard
    // already knows its id), so the user does not re-pick it by hand.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(screen.getByRole('combobox')).toHaveValue('session-1');
    expect(screen.getByRole('button', { name: 'Reserve a Spot' })).toBeInTheDocument();

    // Move back to the Session step and forward again: the selection and
    // its Reserve action survive the remount (story 45).
    await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByRole('heading', { name: 'Reservation' })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('session-1');
    expect(screen.getByRole('button', { name: 'Reserve a Spot' })).toBeInTheDocument();

    // The retained selection is what the Reserve action uses.
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));
    await waitFor(() =>
      expect(services.session.createReservation).toHaveBeenCalledWith('session-1', {
        participantId: 'participant-1',
      }),
    );
  });

  it('scopes the Reservation dropdown to the selected Gym: switching Gym hides and clears the old Session, then restores it when switching back', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    // Each Gym has its own already-propagated Room in the read model.
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) =>
      gymId === 'gym-1'
        ? [{ id: 'room-1', name: 'Room One' }]
        : [{ id: 'room-2', name: 'Room Two' }],
    );
    renderApp(services);

    // Gym A: select it, pick its existing Room, and schedule a Session.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym A/)).toBeInTheDocument();
    let gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[0]);

    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByText(/Room One \(id: room-1\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));

    await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();

    // The Session is reservable under Gym A.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByRole('option', { name: /Yoga class/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reserve a Spot' })).toBeInTheDocument();

    // Switch to Gym B.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[1]);

    // The old Gym A Session is not offered for Reserving in Gym B and the
    // stale selection (and its Reserve action) is cleared, so it cannot be
    // reserved from the wrong Gym.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByRole('heading', { name: 'Reservation' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Yoga class/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reserve a Spot' })).toBeNull();
    expect(screen.getByRole('combobox')).toHaveValue('');
    // Merely switching Gym never issues a reservation for the old Session.
    expect(services.session.createReservation).not.toHaveBeenCalled();

    // Switch back to Gym A: the Session was filtered out, not deleted, so it
    // is listed again. The selection itself stays cleared (the Gym change
    // invalidated it); the User explicitly re-picks it.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    gymSelectButtons = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectButtons[0]);
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByRole('option', { name: /Yoga class/ })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(services.session.createReservation).not.toHaveBeenCalled();
  });
});
