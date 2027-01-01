import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import {
  renderApp,
  asMock,
  seedAuth,
  goToSessionStep,
  fillSessionForm,
} from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';
import type { CreateSessionRequest, SessionResponse } from '../api/types';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider, useWizard } from '../wizard/WizardContext';
import { Shell } from '../components/App';

// Test-only control that invokes the same wizard action the global Retry
// button uses, so a test can prove the Retry action is disarmed after a
// successful manual resubmit even once the Retry button has unmounted.
function RetryActionProbe() {
  const { retryWait } = useWizard();
  return (
    <button type="button" onClick={() => void retryWait()}>
      invoke-retry-action
    </button>
  );
}

function renderAppWithRetryProbe(services: ReturnType<typeof createFakeServices>) {
  return render(
    <ServicesProvider services={services}>
      <AuthProvider>
        <WizardProvider>
          <Shell />
          <RetryActionProbe />
        </WizardProvider>
      </AuthProvider>
    </ServicesProvider>,
  );
}

function sessionResponse(id: string, request: Omit<CreateSessionRequest, 'trainerId'>): SessionResponse {
  return {
    id,
    name: request.name,
    description: request.description,
    numParticipants: 0,
    maxParticipants: request.maxParticipants,
    startDateTime: request.startDateTime,
    endDateTime: request.endDateTime,
    categories: request.categories,
  };
}

// Subscription -> Gym -> Room, the middle of every end-to-end walk:
// create the Pro Subscription, a Gym, then a Room (the Room syncs
// immediately against the fake room list).
async function subscribeCreateGymAndRoom(): Promise<void> {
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
}

// Makes the Participant Profile one created in this wizard run: the
// restored profiles list only Admin + Trainer, and creating the
// Participant returns "participant-created" (which createProfile then
// re-reads through listProfiles).
function mockParticipantCreatedThisRun(services: ReturnType<typeof createFakeServices>): void {
  let participantId: string | undefined;
  asMock(services.user.listProfiles).mockImplementation(async () => ({
    adminId: 'admin-1',
    trainerId: 'trainer-1',
    participantId,
  }));
  asMock(services.user.createParticipantProfile).mockImplementation(async () => {
    participantId = 'participant-created';
    return { id: 'participant-created' };
  });
}

// Creates the Participant Profile in this run, walks Subscription ->
// Gym -> Room, then schedules the Session, leaving the wizard on the
// Session step with session-1 ready to reserve.
async function createParticipantAndReachSession(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
  expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /6\. Participant Profile/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Create Participant Profile' }));
  expect(
    await screen.findByText(/Participant Profile id: participant-created/),
  ).toBeInTheDocument();
  await subscribeCreateGymAndRoom();
  await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
  await fillSessionForm();
  await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
  expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
}

describe('Trainer/Participant propagation waits', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 1000 });
    seedAuth();
  });

  it('retries the createSession action while the Trainer Profile has not propagated', async () => {
    const services = createFakeServices();
    // Only the Admin Profile is restored; the Trainer Profile is
    // created in this wizard run.
    let trainerId: string | undefined;
    asMock(services.user.listProfiles).mockImplementation(async () => ({
      adminId: 'admin-1',
      trainerId,
    }));
    asMock(services.user.createTrainerProfile).mockImplementation(async () => {
      trainerId = 'trainer-created';
      return { id: 'trainer-created' };
    });

    // The first createSession attempt fails with 404
    // "Trainer not found"; a second attempt is held back on a gate
    // and then also fails; only the third attempt creates the
    // Session.
    let releaseTrainer!: () => void;
    const trainerGate = new Promise<void>((resolve) => {
      releaseTrainer = resolve;
    });
    let createSessionCalls = 0;
    asMock(services.session.createSession).mockImplementation(async (roomId: string, request: CreateSessionRequest) => {
      void roomId;
      createSessionCalls += 1;
      if (createSessionCalls === 1) {
        throw new ApiError(404, 'Trainer not found');
      }
      if (createSessionCalls === 2) {
        await trainerGate;
        throw new ApiError(404, 'Trainer not found');
      }
      return sessionResponse('session-1', request);
    });

    renderApp(services);

    // Walk to the Session step, then create the Trainer Profile in
    // this run (navigating back to its step).
    await goToSessionStep();
    await userEvent.click(screen.getByRole('button', { name: /5\. Trainer Profile/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Trainer Profile' }));
    expect(await screen.findByText(/Trainer Profile id: trainer-created/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /9\. Session/ }));
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    // The first attempt failed with the pending signal, so the wait
    // for the Trainer Profile starts.
    expect(
      await screen.findByText(
        'Waiting for the Trainer Profile to propagate into Session Reservation',
      ),
    ).toBeInTheDocument();
    // The second attempt has already been invoked (it is held back
    // on the gate).
    expect(services.session.createSession).toHaveBeenCalledTimes(2);

    // Release the gate: the second attempt still fails, then the
    // third attempt creates the Session.
    releaseTrainer();
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
    expect(services.session.createSession).toHaveBeenCalledTimes(3);
    // Only the successful attempt created the Session.
    expect(
      asMock(services.session.createSession).mock.calls[2][1],
    ).toMatchObject({ trainerId: 'trainer-created' });
    expect(
      screen.queryByText(
        'Waiting for the Trainer Profile to propagate into Session Reservation',
      ),
    ).not.toBeInTheDocument();
  });

  it('fails immediately when createSession fails with a 404 other than "Trainer not found"', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();
    await fillSessionForm();
    asMock(services.session.createSession).mockRejectedValue(
      new ApiError(404, 'Room not found'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    expect(await screen.findByText(/Room not found/)).toBeInTheDocument();
    // No retry: the failing attempt was the only one.
    expect(services.session.createSession).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(
        /Waiting for the Trainer Profile to propagate into Session Reservation/,
      ),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Session id:/)).not.toBeInTheDocument();
  });

  it('waits for the created Participant via the participant sessions read endpoint before reserving a spot', async () => {
    const services = createFakeServices();
    // Only the Admin and Trainer Profiles are restored; the
    // Participant Profile is created in this wizard run.
    mockParticipantCreatedThisRun(services);

    // The read endpoint 404s ("Participant not found") until the
    // Participant Profile has propagated.
    let probeCalls = 0;
    asMock(services.session.listParticipantSessions).mockImplementation(async () => {
      probeCalls += 1;
      if (probeCalls <= 2) {
        throw new ApiError(404, 'Participant not found');
      }
      return [];
    });

    renderApp(services);
    await createParticipantAndReachSession();

    // Reserve a spot on the Reservation step. The reservation must
    // wait for the Participant's probe (read endpoint) to succeed first.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    const sessionSelect = screen.getByRole('combobox');
    await userEvent.selectOptions(sessionSelect, 'session-1');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));

    // The reservation happens only after the read probe resolves.
    await waitFor(() => expect(services.session.createReservation).toHaveBeenCalled());
    expect(services.session.createReservation).toHaveBeenCalledWith('session-1', {
      participantId: 'participant-created',
    });
    // The probe was called with the created Participant id.
    expect(asMock(services.session.listParticipantSessions).mock.calls[0][0]).toBe('participant-created');
    // Two 404 probes (propagation still pending), then the success.
    expect(probeCalls).toBeGreaterThanOrEqual(2);
  });

  it('surfaces an unexpected participant probe failure instead of burning the timeout', async () => {
    const services = createFakeServices();
    // Only the Admin and Trainer Profiles are restored; the
    // Participant Profile is created in this wizard run.
    mockParticipantCreatedThisRun(services);
    // A probe failure the participant read cannot absorb (not a 404
    // "not found yet"): the wait must surface it.
    asMock(services.session.listParticipantSessions).mockImplementation(async () => {
      throw new Error('probe exploded');
    });

    renderApp(services);
    await createParticipantAndReachSession();

    // Reserve a spot: the reservation must stop on the unexpected
    // probe failure, not time out silently.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    const sessionSelect = screen.getByRole('combobox');
    await userEvent.selectOptions(sessionSelect, 'session-1');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));

    expect(await screen.findByText('probe exploded')).toBeInTheDocument();
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
    expect(services.session.createReservation).not.toHaveBeenCalled();
  });

  it('does not show a propagation timeout banner for restored profiles', async () => {
    const services = createFakeServices();
    renderApp(services);
    await waitFor(() => expect(asMock(services.user.listProfiles)).toHaveBeenCalled());
    // Give any (incorrect) startup wait time to fail.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Waiting for the /)).not.toBeInTheDocument();
  });

  it('re-runs the pending Session creation on Retry even when the user is on another step', async () => {
    const services = createFakeServices();
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    asMock(services.session.createSession).mockRejectedValue(
      new ApiError(404, 'Trainer not found'),
    );
    renderApp(services);
    await goToSessionStep();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    // The Trainer never propagates: the bounded wait times out.
    // The failure is recorded on waitFailureStep (the Session step
    // that triggered the wait), and the inline error says the
    // Trainer Profile has not propagated yet.
    expect(
      await screen.findByText(/The Trainer Profile has not propagated to Session Reservation yet/),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Propagation timed out/)).toBeInTheDocument();
    const createSessionMock = asMock(services.session.createSession);
    const callsAfterTimeout = createSessionMock.mock.calls.length;

    // Move to another step (off the step the failure was recorded on).
    await userEvent.click(screen.getByRole('button', { name: /11\. Sessions/ }));

    // Retry re-attempts the pending createSession request.
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(createSessionMock.mock.calls.length).toBeGreaterThan(callsAfterTimeout),
    );
  });

  it('retries the Reservation on Retry after the Participant wait timed out and clears the stale error when it succeeds', async () => {
    const services = createFakeServices();
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    // Only the Admin and Trainer Profiles are restored; the Participant
    // Profile is created in this wizard run and never propagates: the
    // Reservation step waits for it and times out.
    mockParticipantCreatedThisRun(services);
    asMock(services.session.listParticipantSessions).mockImplementation(async () => {
      throw new ApiError(404, 'Participant not found');
    });

    renderApp(services);
    await createParticipantAndReachSession();

    // Reserve a spot. The probe never 200s, so the wait times out.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    const sessionSelect = screen.getByRole('combobox');
    await userEvent.selectOptions(sessionSelect, 'session-1');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));

    expect(await screen.findByText(/The Participant Profile has not propagated/)).toBeInTheDocument();
    expect(await screen.findByText(/Propagation timed out/)).toBeInTheDocument();
    expect(services.session.createReservation).not.toHaveBeenCalled();

    // The Participant propagates after the timeout, on the next probe.
    asMock(services.session.listParticipantSessions).mockResolvedValue([]);
    const reservationMock = asMock(services.session.createReservation);

    // Retry finishes the reservation it was interrupted in; the stale
    // timeout error is cleared when the retried wait succeeds.
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(reservationMock).toHaveBeenCalledWith('session-1', {
        participantId: 'participant-created',
      }),
    );
    expect(screen.queryByText(/The Participant Profile has not propagated/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
  });

  it('clears the stale timeout banner and Retry when a direct re-submit creates the Session', async () => {
    const services = createFakeServices();
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    asMock(services.session.createSession).mockRejectedValue(
      new ApiError(404, 'Trainer not found'),
    );
    renderApp(services);
    await goToSessionStep();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    // The Trainer never propagates: the wait times out and the Retry
    // banner is armed.
    expect(await screen.findByText(/The Trainer Profile has not propagated/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();

    // The Trainer propagates; the user re-submits the form directly
    // (not via the banner Retry).
    asMock(services.session.createSession).mockImplementation(
      async (_roomId: string, request: CreateSessionRequest) => sessionResponse('session-1', request),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    // The Session is created and the stale timeout UI is cleared, so no
    // Retry stays armed to re-POST a duplicate Session.
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
  });

  it('issues a single createSession POST when Create Session is double-clicked while the first request is in flight', async () => {
    const services = createFakeServices();
    renderApp(services);
    await goToSessionStep();
    await fillSessionForm();

    // Hold the first createSession request open so the second click
    // arrives while the first submission is still in flight (before a
    // propagation wait would disable the button).
    let releaseFirst!: (session: SessionResponse) => void;
    const firstResponse = new Promise<SessionResponse>((resolve) => {
      releaseFirst = resolve;
    });
    let firstRequest: CreateSessionRequest | undefined;
    let createCalls = 0;
    asMock(services.session.createSession).mockImplementation(
      async (_roomId: string, request: CreateSessionRequest) => {
        createCalls += 1;
        if (createCalls === 1) {
          firstRequest = request;
          return firstResponse;
        }
        return sessionResponse('session-dup', request);
      },
    );

    const submit = screen.getByRole('button', { name: 'Create Session' });
    await userEvent.click(submit);
    // The first POST is in flight and the re-entry guard is held.
    await waitFor(() => expect(createCalls).toBe(1));

    // A second click in the same in-flight window must not POST again.
    await userEvent.click(submit);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(createCalls).toBe(1);

    releaseFirst(sessionResponse('session-1', firstRequest as CreateSessionRequest));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
    expect(createCalls).toBe(1);
  });

  it('keeps a Session created during a Gym switch tagged to its original Gym and does not preselect it in the new Gym', async () => {
    const services = createFakeServices();
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) =>
      gymId === 'gym-2'
        ? [{ id: 'room-2', name: 'Room B' }]
        : [{ id: 'room-1', name: 'Room A' }],
    );

    // The first createSession attempt signals Trainer propagation pending;
    // the retry attempt is held on a gate until after the User switches Gym.
    let releaseCreate!: (session: SessionResponse) => void;
    const retryGate = new Promise<SessionResponse>((resolve) => {
      releaseCreate = resolve;
    });
    let createCalls = 0;
    let capturedRequest: CreateSessionRequest | undefined;
    asMock(services.session.createSession).mockImplementation(
      async (_roomId: string, request: CreateSessionRequest) => {
        createCalls += 1;
        if (createCalls === 1) {
          throw new ApiError(404, 'Trainer not found');
        }
        capturedRequest = request;
        return retryGate;
      },
    );

    renderApp(services);
    await goToSessionStep();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(
      await screen.findByText(/Waiting for the Trainer Profile to propagate/),
    ).toBeInTheDocument();
    await waitFor(() => expect(createCalls).toBe(2));

    // Switch to Gym B while the retried creation is still in flight.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    const gymSelects = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelects[1]);

    // The delayed creation now succeeds in Gym A's Room.
    releaseCreate(sessionResponse('session-1', capturedRequest as CreateSessionRequest));
    await waitFor(() =>
      expect(
        screen.queryByText(/Waiting for the Trainer Profile to propagate/),
      ).not.toBeInTheDocument(),
    );

    // In Gym B the Session is neither listed nor preselected, so it cannot
    // be reserved from the wrong Gym.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByRole('heading', { name: 'Reservation' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Yoga class/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reserve a Spot' })).toBeNull();
    expect(screen.getByRole('combobox')).toHaveValue('');

    // Back in Gym A the Session is listed under its submit-time Gym.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    const gymSelectsBack = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelectsBack[0]);
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    expect(await screen.findByRole('option', { name: /Yoga class/ })).toBeInTheDocument();
    expect(services.session.createReservation).not.toHaveBeenCalled();
  });

  it('invalidates the pending Reservation Retry when the User switches Gym after a Participant timeout', async () => {
    const services = createFakeServices();
    setWaitConfig({ intervalMs: 5, timeoutMs: 50 });
    mockParticipantCreatedThisRun(services);
    asMock(services.session.listParticipantSessions).mockRejectedValue(
      new ApiError(404, 'Participant not found'),
    );
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    asMock(services.session.listRooms).mockImplementation(async (gymId: string) =>
      gymId === 'gym-2'
        ? [{ id: 'room-2', name: 'Room B' }]
        : [{ id: 'room-1', name: 'Room A' }],
    );

    renderApp(services);
    await createParticipantAndReachSession();

    // The Session is auto-selected; Reserve waits on the unpropagated
    // Participant and times out, arming the global Retry.
    await userEvent.click(screen.getByRole('button', { name: /10\. Reservation/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Reserve a Spot' }));
    expect(
      await screen.findByText(/The Participant Profile has not propagated/),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(services.session.createReservation).not.toHaveBeenCalled();

    // Switch to Gym B: the Reservation-scoped timeout banner and its Retry
    // are dismissed and the pending Reservation is dropped.
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    const gymSelects = screen.getAllByRole('button', { name: 'Select' });
    await userEvent.click(gymSelects[1]);

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();

    // Even after the Participant would propagate, no stale Retry reserves
    // the old Gym's Session.
    asMock(services.session.listParticipantSessions).mockResolvedValue([]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(services.session.createReservation).not.toHaveBeenCalled();
  });

  it('cannot create the Session again through Retry after a successful manual resubmit', async () => {
    const services = createFakeServices();
    setWaitConfig({ intervalMs: 5, timeoutMs: 40 });
    asMock(services.session.createSession).mockRejectedValue(
      new ApiError(404, 'Trainer not found'),
    );
    renderAppWithRetryProbe(services);
    await goToSessionStep();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));

    // The Trainer never propagates: the bounded wait times out and Retry arms.
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    const callsAtTimeout = asMock(services.session.createSession).mock.calls.length;
    expect(callsAtTimeout).toBeGreaterThan(1);

    // The User fixes nothing about the Gym/Room but re-submits by hand after
    // the service recovers; this single attempt creates the Session.
    asMock(services.session.createSession).mockImplementation(
      async (_roomId: string, request: CreateSessionRequest) => sessionResponse('session-1', request),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByText('Session id: session-1')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument(),
    );
    const callsAfterResubmit = asMock(services.session.createSession).mock.calls.length;
    expect(callsAfterResubmit).toBe(callsAtTimeout + 1);

    // Invoke the exact wizard action the Retry button runs: it must be
    // disarmed (the pending request was cleared and the failure step reset),
    // so no second createSession POST is issued.
    await userEvent.click(screen.getByRole('button', { name: 'invoke-retry-action' }));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(asMock(services.session.createSession).mock.calls.length).toBe(callsAfterResubmit);
    expect(screen.getAllByText('Session id: session-1')).toHaveLength(1);
  });

  it('names the target Gym in the Session Retry banner after switching Gym', async () => {
    const services = createFakeServices();
    setWaitConfig({ intervalMs: 5, timeoutMs: 40 });
    asMock(services.gym.listGyms).mockResolvedValue([
      { id: 'gym-1', name: 'Gym A' },
      { id: 'gym-2', name: 'Gym B' },
    ]);
    asMock(services.session.createSession).mockRejectedValue(
      new ApiError(404, 'Trainer not found'),
    );
    renderApp(services);
    await goToSessionStep();
    await fillSessionForm();
    await userEvent.click(screen.getByRole('button', { name: 'Create Session' }));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();

    // Switch to Gym B while the Session Retry stays armed (Session creation
    // is bound to the Gym A Room captured at submit time).
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByText(/Gym B/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Select' })[1]);

    // The Retry banner remains and names the Gym the Session will be created
    // in, not the Gym currently being viewed.
    const retryButton = await screen.findByRole('button', { name: 'Retry' });
    const retryBanner = retryButton.closest('.form-error') ?? retryButton.parentElement;
    expect(retryBanner).not.toBeNull();
    expect(retryBanner).toHaveTextContent(
      /Session will be created in the selected Gym \(Gym A\)/,
    );
    expect(retryBanner).not.toHaveTextContent(/Gym B/);
  });
});
