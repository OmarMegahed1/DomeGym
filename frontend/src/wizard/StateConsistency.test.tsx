import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth, goToSessionStep, fillSessionForm } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';

// Regression coverage for issue #9: wizard state consistency.
describe('Wizard state consistency — profile ids', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 500 });
    window.localStorage.clear();
    seedAuth();
  });

  it('stores each created Profile id under profiles.adminId/trainerId/participantId even when the profile-list refetch fails', async () => {
    const services = createFakeServices();
    // The profile-list refetch after creation is best-effort; here it is
    // unavailable, so the optimistic create response must land in the
    // correct profiles.*Id keys rather than stray profiles[kind] keys.
    asMock(services.user.listProfiles).mockRejectedValue(new Error('network down'));
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    expect(await screen.findByText(/Admin Profile: none/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create Trainer Profile' }));
    expect(await screen.findByText(/Trainer Profile: trainer-1/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create Participant Profile' }));
    expect(await screen.findByText(/Participant Profile: participant-1/)).toBeInTheDocument();
  });

  it('can create a Subscription with the new Admin id when the profile-list refetch fails', async () => {
    const services = createFakeServices();
    asMock(services.user.listProfiles).mockRejectedValue(new Error('network down'));
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    // The Admin id is held in profiles.adminId immediately, without the
    // best-effort refetch repairing it.
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
    expect(services.gym.createSubscription).toHaveBeenCalledWith({
      subscriptionType: 'Pro',
      adminId: 'admin-1',
    });
  });
});

describe('Wizard state consistency — Session form', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    window.localStorage.clear();
    seedAuth();
  });

  it('retains all six Session fields across back/forward navigation and submits the retained values', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();

    const values = {
      name: 'Retained Yoga',
      description: 'A retained description',
      maxParticipants: '12',
      startDateTime: '2026-03-01T09:30',
      endDateTime: '2026-03-01T10:45',
      categories: 'Yoga, Pilates',
    };
    await fillSessionForm(values);

    // Move back to the Room step, then forward to Session. The step
    // unmounts and remounts; the six fields must survive (story 45),
    // just as the Gym/Room name fields already do via wizard.form.
    await userEvent.click(screen.getByRole('button', { name: /8\. Room/ }));
    expect(await screen.findByRole('heading', { name: 'Room' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument();

    expect(screen.getByLabelText('Name')).toHaveValue(values.name);
    expect(screen.getByLabelText('Description')).toHaveValue(values.description);
    expect(screen.getByLabelText('Maximum participants')).toHaveValue(Number(values.maxParticipants));
    expect(screen.getByLabelText('Start date-time')).toHaveValue(values.startDateTime);
    expect(screen.getByLabelText('End date-time')).toHaveValue(values.endDateTime);
    expect(screen.getByLabelText('Categories (comma separated)')).toHaveValue(values.categories);

    // The retained values are the ones submitted after the round-trip, so
    // the fields are functionally retained, not merely re-displayed.
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
    expect(services.session.createSession).toHaveBeenCalledWith(
      'room-1',
      expect.objectContaining({
        name: values.name,
        description: values.description,
        maxParticipants: 12,
        startDateTime: values.startDateTime,
        endDateTime: values.endDateTime,
        categories: ['Yoga', 'Pilates'],
        trainerId: 'trainer-1',
      }),
    );
  });
});
