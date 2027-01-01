import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, readStoredAuth } from '../api/http';
import { useServices } from '../services';
import { SUBSCRIPTION_TYPES, isValidSessionCategory } from '../api/types';
import type {
  CreateSessionRequest,
  GymResponse,
  ProfileIds,
  RoomResponse,
  SessionQuery,
  SessionResponse,
  SubscriptionResponse,
  SubscriptionType,
} from '../api/types';
import { waitFor, PropagationTimeoutError } from './wait';
import { parseCsvList } from './csv';

export const STEP_TITLES = [
  'Sign in',
  'My Profiles',
  'Subscription',
  'Gym',
  'Trainer Profile',
  'Participant Profile',
  'Add Trainer to Gym',
  'Room',
  'Session',
  'Reservation',
  'Sessions',
];

export const STEP: Record<string, number> = {
  subscription: STEP_TITLES.indexOf('Subscription'),
  gym: STEP_TITLES.indexOf('Gym'),
  // The Trainer Profile propagation wait is triggered when a Session
  // is scheduled on the Session step, so it is recorded under that
  // step (parallel to room -> Room step, reservation -> Reservation).
  session: STEP_TITLES.indexOf('Session'),
  room: STEP_TITLES.indexOf('Room'),
  reservation: STEP_TITLES.indexOf('Reservation'),
};

export type ProfileKind = 'admin' | 'trainer' | 'participant';

export type AdminPropagation = 'unknown' | 'waiting' | 'ready' | 'timed-out';

// A Session held in wizard state carries the Gym it was created/listed
// under. The Session API response omits gymId/roomId (see docs/specs/
// frontend.md), so the wizard records the owning Gym itself to scope the
// Reservation dropdown to the selected Gym and avoid mixing Gyms.
export type WizardSession = SessionResponse & { gymId: string | null };

// The Browse Sessions step is a self-contained search view, but its
// filters, results, and inline error are held in wizard state so the view
// survives back/forward remounts like the rest of the wizard (story 45).
export interface BrowseState {
  gymId: string;
  startDateTime: string;
  endDateTime: string;
  categories: string;
  results: SessionResponse[] | null;
  error: string | null;
}

// The Browse filter fields that are plain strings (results/error are set by
// the search action, not by an input).
export type BrowseFilterField = 'gymId' | 'startDateTime' | 'endDateTime' | 'categories';

export interface WizardState {
  step: number;
  form: Record<string, string>;
  profiles: ProfileIds;
  adminPropagation: AdminPropagation;
  subscription: SubscriptionResponse | null;
  gyms: GymResponse[];
  gymId: string | null;
  rooms: RoomResponse[];
  roomId: string | null;
  trainerId: string | null;
  participantId: string | null;
  sessions: WizardSession[];
  // Sessions the Participant has reserved (refreshed from
  // GET /participants/{participantId}/sessions).
  participantSessions: SessionResponse[];
  // The last Session created in this run; drives the Session step's
  // "Created session" confirmation panel.
  sessionId: string | null;
  // The Session selected in the Reservation step's dropdown (the <entity>Id
  // selection parallel to gymId/roomId). It is separate from sessionId because
  // the User may reserve a different listed Session than the one just
  // created; it defaults to the new Session, survives back/forward remounts,
  // and is cleared when the selected Gym changes.
  reservationSessionId: string | null;
  error: string | null;
  notice: string | null;
  waiting: string | null;
  waitFailed: boolean;
  // The step whose cross-service wait timed out. Drives the Retry button so
  // it retries the wait that actually failed, not whatever step is open.
  waitFailureStep: number | null;
  // Display name of the Gym that a pending/timed-out Session creation is
  // bound to (captured at submit time). The Session Retry banner shows it so
  // the target stays clear after the User switches Gym. Null when no Session
  // creation is pending.
  sessionRetryGymName: string | null;
  // Persisted Browse Sessions search view (filters + last result/error).
  browse: BrowseState;
}

export interface CreateSessionValues {
  name: string;
  description: string;
  maxParticipants: number;
  startDateTime: string;
  endDateTime: string;
  categories: string[];
}

interface WizardContextValue extends WizardState {
  adminPending: boolean;
  // True while the Admin Profile propagation wait has timed out.
  adminTimedOut: boolean;
  // While the Admin Profile has not propagated, the Subscription step and
  // the steps that depend on a Subscription (Gym) are blocked.
  isStepBlocked: (step: number) => boolean;
  goTo: (step: number) => void;
  setForm: (key: string, value: string) => void;
  loadProfiles: () => Promise<void>;
  loadSubscription: () => Promise<void>;
  createProfile: (kind: ProfileKind) => Promise<void>;
  createSubscription: () => Promise<void>;
  createGym: (name: string) => Promise<void>;
  selectGym: (id: string) => void;
  selectRoom: (id: string) => void;
  selectReservationSession: (id: string) => void;
  addTrainerToGym: () => Promise<void>;
  createRoom: (name: string) => Promise<void>;
  deleteRoom: (roomId: string) => Promise<void>;
  createSession: (values: CreateSessionValues) => Promise<void>;
  reserveSpot: (sessionId: string) => Promise<void>;
  cancelReservation: (sessionId: string) => Promise<void>;
  retryWait: () => Promise<void>;
  setBrowseField: (field: BrowseFilterField, value: string) => void;
  searchBrowseSessions: () => Promise<void>;
}

const initialState: WizardState = {
  step: 0,
  form: {},
  profiles: {},
  adminPropagation: 'unknown',
  subscription: null,
  gyms: [],
  gymId: null,
  rooms: [],
  roomId: null,
  trainerId: null,
  participantId: null,
  sessions: [],
  participantSessions: [],
  sessionId: null,
  reservationSessionId: null,
  error: null,
  notice: null,
  waiting: null,
  waitFailed: false,
  waitFailureStep: null,
  sessionRetryGymName: null,
  browse: {
    gymId: '',
    startDateTime: '',
    endDateTime: '',
    categories: '',
    results: null,
    error: null,
  },
};

const PROFILE_LABELS = {
  admin: 'Admin Profile',
  trainer: 'Trainer Profile',
  participant: 'Participant Profile',
} as const;

// The single mapping from a Profile kind to its id field on ProfileIds.
// createProfile reads the existing id and writes the new one through this
// map, so the raw kind ('admin'/'trainer'/'participant') is never used as a
// profiles key — those raw names are not members of ProfileIds.
const PROFILE_ID_KEY: Record<ProfileKind, keyof ProfileIds> = {
  admin: 'adminId',
  trainer: 'trainerId',
  participant: 'participantId',
};

const WizardContext = createContext<WizardContextValue | null>(null);

function errorDetail(error: ApiError, fallback: string): string {
  return error.message && error.message !== 'Request failed' ? error.message : fallback;
}

/**
 * Validates the Session form values before any API call: the name is
 * required, the date-times must be present with the start before the
 * end, and every category must be a known SessionCategory. Returns an
 * inline error message, or null when valid. Date-time validity beyond
 * "start before end" is left to the service's 400 response (story 36).
 */
function validateSessionInput(values: CreateSessionValues): string | null {
  if (!values.name.trim()) {
    return 'Session name is required.';
  }
  if (!values.startDateTime || !values.endDateTime) {
    return 'Start and end date-time are required.';
  }
  const start = new Date(values.startDateTime);
  const end = new Date(values.endDateTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Invalid date and time.';
  }
  if (start.getTime() >= end.getTime()) {
    return 'Invalid date and time.';
  }
  const invalidCategories = values.categories.filter((category) => !isValidSessionCategory(category));
  if (invalidCategories.length > 0) {
    return `Invalid category: ${invalidCategories.join(', ')}.`;
  }
  return null;
}

// createSession's propagation-pending signal: the Session Reservation
// service looks the Trainer up and returns 404 "Trainer not found"
// until the TrainerProfileCreated event is applied. The exact message
// match is deliberate — other 404s (e.g. "Room not found") are real
// failures and must not be retried, because retrying an ambiguous
// create could duplicate the Session.
function isTrainerNotPropagated(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 404 &&
    error.message === 'Trainer not found'
  );
}

export function useWizard(): WizardContextValue {
  const context = useContext(WizardContext);
  if (context === null) {
    throw new Error('useWizard must be used within a WizardProvider');
  }
  return context;
}

export function WizardProvider({ children }: { children: ReactNode }) {
  const services = useServices();
  const [state, setState] = useState<WizardState>(initialState);
  const profilesLoadId = useRef(0);
  // Profile ids whose cross-service propagation wait already
  // completed, so that the same id is never waited for twice.
  const propagatedIds = useRef(new Set<string>());
  // The request of a Session creation that is pending on the Trainer
  // Profile propagation, so the wait's Retry can re-attempt it. The owning
  // Gym id is captured at submit time (the Session response omits gymId) so
  // a Gym switch during the wait cannot re-tag the created Session.
  const pendingSessionRequest = useRef<{
    roomId: string;
    gymId: string | null;
    gymName: string | null;
    request: CreateSessionRequest;
  } | null>(null);
  // The request of a Reservation that is pending on the Participant
  // Profile propagation, so the wait's Retry can finish it. Only the
  // Session id is needed: reserveSpot re-reads the Participant id.
  const pendingReservation = useRef<{ sessionId: string } | null>(null);
  // Synchronous re-entry guards for the two actions that create
  // server resources. The Submit buttons only disable once a wait
  // sets `waiting`; the first POST can fire before that re-render, so
  // a double-click must not issue two createSession/createReservation
  // calls (the services do not dedupe them).
  const sessionSubmitting = useRef(false);
  const reservationSubmitting = useRef(false);

  const update = (fn: (s: WizardState) => WizardState): void => {
    setState((current) => fn(current));
  };

  useEffect(() => {
    // On mount, restore the persisted profile ids and subscription so a
    // returning user resumes instead of recreating them.
    void loadProfiles();
    void loadSubscription();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyError = (error: unknown): void => {
    if (error instanceof ApiError) {
      update((s) => ({ ...s, error: error.message }));
    } else {
      update((s) => ({
        ...s,
        error: error instanceof Error ? error.message : 'Unknown error',
      }));
    }
  };

  // Inline error for a known, already-formatted message (as opposed to
  // applyError, which derives the message from an unknown error).
  const setError = (message: string): void => {
    update((s) => ({ ...s, error: message }));
  };

  // Dismisses a stale global error when the User starts a fresh attempt.
  // The clear is synchronous at attempt start, so it can never erase an
  // error a newer attempt has yet to produce; success updates then preserve
  // the latest state through their functional setState spread. It deliberately
  // leaves waitFailed/waitFailureStep untouched and skips the error while a
  // propagation Retry banner is pending, so an unrelated action cannot dismiss
  // that banner's feedback or its Retry (the banner itself is driven by
  // waitFailed and the remembered pending-* refs).
  const dismissStaleError = (): void => {
    update((s) => (s.waitFailed ? s : { ...s, error: null }));
  };

  const runWait = async (
    step: number,
    description: string,
    predicate: () => Promise<boolean> | boolean,
  ): Promise<boolean> => {
    // A new wait supersedes any earlier failure: clear a stale timeout
    // banner so the pending failure always refers to the wait in flight.
    update((s) => ({ ...s, waiting: description, waitFailed: false, waitFailureStep: null }));
    try {
      await waitFor(predicate);
      update((s) => ({ ...s, waiting: null }));
      return true;
    } catch (error) {
      if (error instanceof PropagationTimeoutError) {
        update((s) => ({ ...s, waiting: null, waitFailed: true, waitFailureStep: step }));
        return false;
      }
      // A real error from the predicate (network failure, unexpected
      // API error) is a failure, not "not yet": surface it.
      update((s) => ({ ...s, waiting: null }));
      throw error;
    }
  };

  const goTo = (step: number): void => {
    update((s) => ({ ...s, step, error: null, notice: null }));
  };

  const setForm = (key: string, value: string): void => {
    update((s) => ({ ...s, form: { ...s.form, [key]: value } }));
  };

  const refreshParticipantSessions = async (
    participantId: string | null = state.participantId,
  ): Promise<void> => {
    if (!participantId) {
      return;
    }
    try {
      const sessions = await services.session.listParticipantSessions(participantId);
      update((s) => ({ ...s, participantSessions: sessions ?? [] }));
    } catch {
      // best-effort refresh
    }
  };

  const loadProfiles = async (): Promise<void> => {
    const user = readStoredAuth();
    if (!user) {
      return;
    }
    const requestId = ++profilesLoadId.current;
    try {
      const ids = await services.user.listProfiles(user.id);
      if (ids && requestId === profilesLoadId.current) {
        // The profile list endpoint is the source of truth for the ids the
        // User holds.
        update((s) => ({
          ...s,
          profiles: {
            adminId: ids.adminId ?? undefined,
            participantId: ids.participantId ?? undefined,
            trainerId: ids.trainerId ?? undefined,
          },
          participantId: ids.participantId ?? null,
          trainerId: ids.trainerId ?? null,
        }));
        // No cross-service propagation waits are started here on
        // purpose: a returning User's profiles are already known to be
        // (or not to be) propagated, and pre-waiting on restored ids
        // would surface spurious "Propagation timed out" banners on
        // load. Propagation waits run only when the dependent action
        // is taken (creating the profile, adding the Trainer,
        // scheduling, or reserving).
        // Load the Participant's reserved Sessions (best-effort).
        await refreshParticipantSessions(ids.participantId ?? null);
      }
    } catch {
      // profiles listing is best-effort
    }
  };

  const loadSubscription = async (): Promise<void> => {
    try {
      const subs = await services.gym.listSubscriptions();
      if (subs && subs.length > 0) {
        const sub = subs[0];
        update((s) => ({ ...s, subscription: sub }));
        // Load the gyms under the restored subscription.
        try {
          const gyms = await services.gym.listGyms(sub.id);
          update((s) => ({ ...s, gyms: gyms ?? [] }));
        } catch {
          // best-effort
        }
      }
    } catch {
      // best-effort
    }
  };

  // Ids created in this wizard run (Trainer/Participant Profile ids
  // returned by createProfile, Room ids returned by createRoom).
  // Only these ids are waited for: ids restored from loadProfiles are
  // already known to be (or not to be) propagated.
  const createdIds = useRef(new Set<string>());

  const isCreatedThisRun = (id: string | null): boolean => !!id && createdIds.current.has(id);

  // Track an id created in this wizard run: only ids created in this
  // run are waited for (never pre-existing ids).
  const trackIdForThisRun = (id: string): void => {
    createdIds.current.add(id);
  };

  // A propagation probe treats only the expected 404 ("not found yet")
  // as "not yet". Any other service error (5xx, a different 404) and
  // any non-API failure is a real failure of the probe: it must
  // surface, not burn the configured timeout before being mislabelled
  // as a propagation timeout.
  const isPropagationNotYet = (error: unknown): boolean =>
    error instanceof ApiError && error.status === 404;

  // Runs one read probe and normalizes its outcome for a wait: a
  // resolved probe means "propagated" (the check itself decides what
  // resolved data counts as present), the expected 404 means "not
  // yet" (false), and every other error propagates.
  const probeReadiness = async (check: () => Promise<boolean>): Promise<boolean> => {
    try {
      return await check();
    } catch (error) {
      if (isPropagationNotYet(error)) {
        return false;
      }
      throw error;
    }
  };

  // Shared shape for "a created id must be visible to the downstream
  // service before the dependent action can proceed": waits only for
  // ids created in this wizard run (never for pre-existing ids) and
  // remembers completed waits so an id is probed at most once.
  const ensureCreatedIdPropagated = async (
    step: number,
    description: string,
    id: string | null,
    check: () => Promise<boolean>,
  ): Promise<boolean> => {
    if (!id || !isCreatedThisRun(id) || propagatedIds.current.has(id)) {
      return true;
    }
    const propagated = await runWait(step, description, check);
    if (propagated) {
      propagatedIds.current.add(id);
    }
    return propagated;
  };

  // The Participant probe: GET /participants/{participantId}/sessions
  // returns 404 "Participant not found" until the
  // ParticipantProfileCreated integration event is applied; a 200
  // (possibly empty) response means the Participant has propagated.
  const participantPropagated = (participantId: string): Promise<boolean> =>
    probeReadiness(async () => {
      await services.session.listParticipantSessions(participantId);
      return true;
    });

  // Only ids created in this wizard run are waited for. The wait is
  // triggered from the Reservation step (the participant id is
  // needed to reserve a spot).
  const ensureParticipantPropagated = async (participantId: string | null): Promise<boolean> => {
    return ensureCreatedIdPropagated(
      STEP.reservation,
      'Waiting for the Participant Profile to propagate into Session Reservation',
      participantId,
      async () => participantPropagated(participantId as string),
    );
  };

  const retryWait = async (): Promise<void> => {
    // The retried wait starts fresh: clear the stale failure message
    // until the task proves it failed again. Successful retries would
    // otherwise leave the old error displayed next to the action that
    // just succeeded.
    update((s) => ({ ...s, waitFailed: false, error: null }));
    const retryTasks: Record<number, () => Promise<unknown>> = {
      [STEP.subscription]: async () => {
        // Re-attempt Subscription creation (the Admin Profile may have
        // propagated since the previous attempt).
        await createSubscription();
      },
      [STEP.room]: async () => {
        // Re-run the Room propagation wait, then complete the same
        // post-propagation refresh createRoom performs on success.
        const propagated = await ensureRoomPropagated(state.roomId);
        if (propagated) {
          await loadRoomsForGym(state.gymId);
        }
      },
      [STEP.session]: async () => {
        // Re-attempt the pending Session creation (the successful
        // attempt creates the Session).
        const pending = pendingSessionRequest.current;
        if (pending) {
          await scheduleSession(
            pending.roomId,
            pending.request,
            pending.gymId,
            pending.gymName,
          );
        }
      },
      [STEP.reservation]: async () => {
        // Re-run the interrupted reservation: reserveSpot re-probes
        // the Participant (cached once propagated) and then creates the
        // Reservation, so the Retry finishes the whole action.
        const pending = pendingReservation.current;
        if (pending) {
          await reserveSpot(pending.sessionId);
        }
      },
    };
    // Retry keys off the step the failure was recorded on
    // (waitFailureStep), not the step the user is currently on.
    const step = state.waitFailureStep;
    if (step === null) {
      return;
    }
    const retryTask = retryTasks[step];
    if (retryTask) {
      try {
        await retryTask();
      } catch (error) {
        // A real error from the retried wait (not a timeout): show it.
        applyError(error);
      }
    }
  };

  const createProfile = async (kind: ProfileKind): Promise<void> => {
    dismissStaleError();
    const user = readStoredAuth();
    if (!user) {
      update((s) => ({ ...s, error: 'You must be signed in first.' }));
      return;
    }
    const idKey = PROFILE_ID_KEY[kind];
    const existing = state.profiles[idKey];
    if (existing) {
      update((s) => ({
        ...s,
        notice: `You already have a ${kind} profile (id: ${existing}).`,
      }));
      return;
    }
    try {
      const response =
        kind === 'admin'
          ? await services.user.createAdminProfile(user.id)
          : kind === 'trainer'
            ? await services.user.createTrainerProfile(user.id)
            : await services.user.createParticipantProfile(user.id);
      if (!response) {
        throw new ApiError(500, 'Profile creation failed');
      }
      // Optimistically patch the explicit profiles.*Id key (via
      // PROFILE_ID_KEY). This makes the new id usable by later steps
      // immediately, even if the best-effort profile-list refetch below
      // fails; that refetch only reconciles the ids with the server's
      // source of truth.
      update((s) => {
        const profiles: ProfileIds = { ...s.profiles };
        profiles[idKey] = response.id;
        return {
          ...s,
          profiles,
          // Trainer/Participant ids are mirrored at the top level for the
          // Session/Reservation actions; Admin has no top-level mirror.
          trainerId: kind === 'trainer' ? response.id : s.trainerId,
          participantId: kind === 'participant' ? response.id : s.participantId,
        };
      });
      if (kind === 'trainer' || kind === 'participant') {
        trackIdForThisRun(response.id);
      }
      // Re-read the profile ids: the profile list endpoint is the source of
      // truth for later steps, and this also supersedes any stale in-flight
      // listing from before the profile was created.
      await loadProfiles();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const detail = errorDetail(error, `${PROFILE_LABELS[kind]} already exists for this User`);
        update((s) => ({ ...s, error: `Conflict: ${detail}` }));
        await loadProfiles();
        return;
      }
      if (error instanceof ApiError && error.status === 403) {
        const detail = errorDetail(error, '');
        update((s) => ({
          ...s,
          error: `403 Forbidden: the bearer token's user id does not match the route user id. Sign in again as the User the token belongs to.${detail ? ` (${detail})` : ''}`,
        }));
        return;
      }
      applyError(error);
    }
  };

  const createSubscription = async (): Promise<void> => {
    dismissStaleError();
    const user = readStoredAuth();
    if (!user) {
      update((s) => ({ ...s, error: 'You must be signed in first.' }));
      return;
    }
    if (!state.profiles.adminId) {
      update((s) => ({ ...s, error: 'Create an Admin Profile first.' }));
      return;
    }
    if (state.subscription) {
      const subscription = state.subscription;
      update((s) => ({
        ...s,
        notice: `You already have a subscription (${subscription.subscriptionType}).`,
      }));
      return;
    }
    const subscriptionType = (state.form.subscriptionType as SubscriptionType) ?? 'Free';
    if (!SUBSCRIPTION_TYPES.includes(subscriptionType)) {
      update((s) => ({ ...s, error: `Invalid Subscription Type: ${subscriptionType}` }));
      return;
    }
    const adminId = state.profiles.adminId as string;

    // POST /subscriptions returns 404 "Admin not found" until the
    // AdminProfileCreated integration event creates the Admin record in
    // Gym Management; that 404 is the signal that propagation is
    // pending. The same call is retried inside the wait; the
    // successful attempt creates the Subscription (no spurious
    // resource). The wait's Retry re-runs this function, which the
    // "already have a Subscription" check makes idempotent.
    const attempt = async (): Promise<SubscriptionResponse | undefined> => {
      try {
        return await services.gym.createSubscription({ subscriptionType, adminId });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          return undefined;
        }
        throw error;
      }
    };

    let result: SubscriptionResponse | undefined;
    try {
      result = await attempt();
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        update((s) => ({
          ...s,
          error: `Invalid Subscription Type: ${errorDetail(error, 'Choose Free, Starter, or Pro')}`,
        }));
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        update((s) => ({
          ...s,
          adminPropagation: 'ready',
          error: errorDetail(error, 'This Admin already has a Subscription.'),
        }));
        // The Admin already holds a Subscription: display the existing one
        // instead of leaving the step blank.
        await loadSubscription();
        return;
      }
      applyError(error);
      return;
    }
    if (!result) {
      update((s) => ({ ...s, adminPropagation: 'waiting' }));
      let ok: boolean;
      try {
        ok = await runWait(
          STEP.subscription,
          'Waiting for the Admin Profile to propagate to Gym Management',
          async () => {
            result = await attempt();
            return result !== undefined;
          },
        );
      } catch (error) {
        // A real error (not the "Admin not found" pending signal)
        // fails the wait immediately and is shown inline.
        applyError(error);
        return;
      }
      if (!ok || !result) {
        update((s) => ({
          ...s,
          adminPropagation: 'timed-out',
          error: 'Could not create a Subscription: Admin not found (propagation timed out).',
        }));
        return;
      }
    }
    update((s) => ({ ...s, adminPropagation: 'ready', subscription: result ?? null }));
  };

  const refreshGymData = async (): Promise<void> => {
    if (!state.subscription) {
      return;
    }
    try {
      const gyms = await services.gym.listGyms(state.subscription.id);
      update((s) => ({ ...s, gyms: gyms ?? [] }));
    } catch {
      // best-effort refresh
    }
  };

  const createGym = async (name: string): Promise<void> => {
    dismissStaleError();
    if (!state.subscription) {
      update((s) => ({ ...s, error: 'Create a Subscription first.' }));
      return;
    }
    if (!name.trim()) {
      update((s) => ({ ...s, error: 'Gym name is required.' }));
      return;
    }
    try {
      const gym = await services.gym.createGym(state.subscription.id, { name: name.trim() });
      if (!gym) {
        throw new ApiError(500, 'Gym creation failed');
      }
      // Optimistic, idempotent add: surface the Gym immediately without ever
      // rendering it twice (the refetch below is authoritative).
      update((s) => ({
        ...s,
        gyms: [...s.gyms.filter((g) => g.id !== gym.id), gym],
      }));
      // Selecting the new Gym also loads its Rooms (Story 28).
      selectGym(gym.id);
      await refreshGymData();
    } catch (error) {
      applyError(error);
    }
  };

  // Loads the Rooms of the given Gym into the wizard state. The
  // fetched list is applied only while that Gym is still the
  // selected one, and the Room selection is reconciled with it:
  // a Room that is no longer listed is no longer selected.
  const loadRoomsForGym = async (gymId: string | null): Promise<void> => {
    if (!gymId) {
      return;
    }
    try {
      const rooms = await services.session.listRooms(gymId);
      update((s) => {
        if (s.gymId !== gymId) {
          return s;
        }
        // Reconcile the selection with the fetched list: a Room
        // that is no longer listed is no longer selected.
        const listedIds = new Set((rooms ?? []).map((room) => room.id));
        const roomId = s.roomId !== null && listedIds.has(s.roomId) ? s.roomId : null;
        return { ...s, rooms: rooms ?? [], roomId };
      });
    } catch {
      // best-effort refresh
    }
  };

  const selectGym = (id: string): void => {
    const gymChanged = state.gymId !== id;
    // Switching Gym invalidates a Reservation interrupted by a Participant
    // propagation timeout: its global Retry must not reserve a Session that
    // belongs to the old Gym and is no longer selectable. A Session-creation
    // Retry is intentionally left armed (it creates a resource in its own
    // captured Gym).
    if (gymChanged) {
      pendingReservation.current = null;
    }
    update((s) => ({
      ...s,
      gymId: id,
      // A Room of a previously selected Gym is not valid for the
      // new Gym, so the Room selection and the Room list are
      // cleared when the Gym changes (they are kept when the
      // same Gym is re-selected). The Reservation Session selection is
      // cleared for the same reason: it belongs to the old Gym's Sessions.
      roomId: s.gymId === id ? s.roomId : null,
      rooms: s.gymId === id ? s.rooms : [],
      reservationSessionId: s.gymId === id ? s.reservationSessionId : null,
      // Dismiss a Reservation-step timeout banner/Retry that belonged to the
      // old Gym; leave Session/Room wait banners untouched.
      ...(s.gymId !== id && s.waitFailureStep === STEP.reservation
        ? { waitFailed: false, waitFailureStep: null, error: null }
        : {}),
    }));
    // Load the selected Gym's Rooms so the Room step can list them
    // (a Gym that already has Rooms shows them) and so they can be
    // selected.
    void loadRoomsForGym(id);
  };

  const selectRoom = (id: string): void => {
    update((s) => ({ ...s, roomId: id }));
  };

  const selectReservationSession = (id: string): void => {
    update((s) => ({ ...s, reservationSessionId: id || null }));
  };

  const addTrainerToGym = async (): Promise<void> => {
    dismissStaleError();
    if (!state.gymId || !state.trainerId) {
      update((s) => ({ ...s, error: 'Select a Gym and a Trainer Profile first.' }));
      return;
    }
    try {
      // 200 with an empty body is a success (uniform success rule). The
      // Gym Management endpoint does not look the Trainer up in Session
      // Reservation, so there is no propagation wait to perform here.
      await services.gym.addTrainer(
        state.subscription?.id ?? '',
        state.gymId,
        { trainerId: state.trainerId },
      );
      update((s) => ({ ...s, notice: 'Trainer added to the Gym.' }));
      // The response has no body; refetch the gym list to reflect the change.
      await refreshGymData();
    } catch (error) {
      applyError(error);
    }
  };

  // The Room probe: GET /gyms/{gymId}/rooms lists the Rooms Session
  // Reservation knows for the Gym. A Room (or the Gym) that has not
  // propagated yet is simply absent from the list: "not yet". Any
  // other read error (a 5xx) is a failure of the read itself and is
  // surfaced instead of burning the timeout.
  const ensureRoomPropagated = async (
    roomId: string | null,
    gymId: string | null = state.gymId,
  ): Promise<boolean> => {
    return ensureCreatedIdPropagated(
      STEP.room,
      'Waiting for the Room to propagate to Session Reservation',
      roomId,
      () =>
        probeReadiness(async () => {
          if (!gymId) {
            return false;
          }
          const rooms = await services.session.listRooms(gymId);
          return (rooms ?? []).some((room) => room.id === roomId);
        }),
    );
  };

  const createRoom = async (name: string): Promise<void> => {
    dismissStaleError();
    // Freeze the owning Gym at submit time: the POST and the propagation wait
    // are async and the User may switch Gym meanwhile, but the Room is created
    // in (and probed/refreshed for) this Gym.
    const owningGymId = state.gymId;
    if (!owningGymId) {
      update((s) => ({ ...s, error: 'Select a Gym first.' }));
      return;
    }
    if (!name.trim()) {
      update((s) => ({ ...s, error: 'Room name is required.' }));
      return;
    }
    try {
      const room = await services.gym.createRoom(owningGymId, { name: name.trim() });
      if (!room) {
        throw new ApiError(500, 'Room creation failed');
      }
      trackIdForThisRun(room.id);
      // Surface the optimistic Room and select it only while the User is
      // still viewing its owning Gym. If they switched Gym during the POST,
      // leave the current Gym's list/selection untouched; the Room is still
      // tracked and probed below and appears when its Gym is revisited.
      update((s) => {
        if (s.gymId !== owningGymId) {
          return s;
        }
        return {
          ...s,
          // The Room list is keyed by id: a Room already listed (e.g. in the
          // read model) replaces that entry instead of duplicating it.
          rooms: [...s.rooms.filter((existing) => existing.id !== room.id), room],
          roomId: room.id,
        };
      });
      // Wait until the Room appears in the owning Gym's Session Reservation
      // room list. runWait sets waitFailed on timeout; a real read error is
      // surfaced by the catch.
      const propagated = await ensureRoomPropagated(room.id, owningGymId);
      if (propagated) {
        // loadRoomsForGym itself discards the result if the selected Gym has
        // since changed; pass the captured id so the correct Gym is fetched.
        await loadRoomsForGym(owningGymId);
      }
    } catch (error) {
      applyError(error);
    }
  };

  const deleteRoom = async (roomId: string): Promise<void> => {
    dismissStaleError();
    if (!state.gymId) {
      update((s) => ({ ...s, error: 'Select a Gym first.' }));
      return;
    }
    try {
      await services.gym.deleteRoom(state.gymId, roomId);
      update((s) => ({
        ...s,
        rooms: s.rooms.filter((room) => room.id !== roomId),
        roomId: s.roomId === roomId ? null : s.roomId,
      }));
      await loadRoomsForGym(state.gymId);
    } catch (error) {
      applyError(error);
    }
  };

  const refreshSessions = async (): Promise<void> => {
    const gymId = state.gymId;
    if (!gymId) {
      return;
    }
    try {
      const sessions = await services.session.listSessions(gymId);
      update((s) => {
        const incoming: WizardSession[] = (sessions ?? []).map((session) => ({
          ...session,
          gymId,
        }));
        const incomingIds = new Set(incoming.map((session) => session.id));
        // The list endpoint is Gym-scoped. Keep Sessions belonging to other
        // Gyms (the Reservation dropdown filters by Gym rather than deleting
        // them) and keep locally created Sessions of this Gym that the
        // asynchronous read model has not projected yet; upsert the fresh
        // Gym-scoped rows by id so participant counts refresh.
        const preserved = s.sessions.filter((existing) => {
          if (existing.gymId !== gymId) {
            return true;
          }
          return !incomingIds.has(existing.id);
        });
        return { ...s, sessions: [...incoming, ...preserved] };
      });
    } catch {
      // best-effort refresh
    }
  };

  // Shared post-204 flow for the reservation endpoints, which return no
  // body: the only observable effect is the Session's participant count,
  // so refetch the Session (when its Room is known) and the lists.
  const refreshAfterReservationChange = async (
    targetRoomId: string | null,
    sessionId: string,
  ): Promise<void> => {
    if (targetRoomId) {
      const session = await services.session.getSession(targetRoomId, sessionId);
      if (session) {
        update((s) => ({
          ...s,
          // Preserve the wizard-recorded owning Gym tag when refreshing
          // the Session's participant count from the body-less 204 flow.
          sessions: s.sessions.map((item) =>
            item.id === session.id ? { ...session, gymId: item.gymId } : item,
          ),
        }));
      }
    }
    await refreshSessions();
    await refreshParticipantSessions();
  };

  const createSession = async (values: CreateSessionValues): Promise<void> => {
    if (!state.roomId || !state.trainerId) {
      update((s) => ({
        ...s,
        error: 'Select a Room and a Trainer Profile (trainer id is derived from your Trainer Profile).',
      }));
      return;
    }
    // Freeze the owning Gym at submit time: the create can await propagation
    // and the User may switch Gym in the meantime, but the Room/Session
    // being created still belongs to this Gym.
    const owningGymId = state.gymId;
    const owningGymName =
      state.gyms.find((gym) => gym.id === owningGymId)?.name ?? null;
    const validationError = validateSessionInput(values);
    if (validationError) {
      setError(validationError);
      return;
    }
    // The Room must have propagated into Session Reservation before
    // the Session can be scheduled (the service looks the Room up).
    try {
      if (!(await ensureRoomPropagated(state.roomId, owningGymId))) {
        setError('The selected Room has not appeared in Session Reservation yet.');
        return;
      }
    } catch (error) {
      // A real error from the room read (not a timeout): surface it.
      applyError(error);
      return;
    }
    const request = {
      name: values.name.trim(),
      description: values.description,
      maxParticipants: values.maxParticipants,
      startDateTime: values.startDateTime,
      endDateTime: values.endDateTime,
      trainerId: state.trainerId,
      categories: values.categories,
    };
    await scheduleSession(state.roomId, request, owningGymId, owningGymName);
  };

  // Schedules a Session with the given createSession request.
  // While the Trainer Profile has not propagated into Session
  // Reservation, the createSession action fails with 404
  // "Trainer not found"; that 404 is treated as "pending" and the
  // same createSession is retried until the Trainer propagates.
  // The successful attempt creates the Session (no spurious
  // resource).
  const scheduleSession = async (
    roomId: string,
    request: CreateSessionRequest,
    owningGymId: string | null,
    owningGymName: string | null,
  ): Promise<void> => {
    // Block a double-clicked Submit from issuing a second createSession.
    if (sessionSubmitting.current) {
      return;
    }
    sessionSubmitting.current = true;
    try {
      let session: SessionResponse | undefined;
      // Returns true once the Session exists; false while the Trainer
      // has not propagated yet; throws on any other failure.
      const attemptOnce = async (): Promise<boolean> => {
        try {
          const created = await services.session.createSession(roomId, request);
          if (!created) {
            throw new ApiError(500, 'Session creation failed');
          }
          session = created;
          return true;
        } catch (error) {
          if (isTrainerNotPropagated(error)) {
            return false;
          }
          throw error;
        }
      };
      try {
        if (!(await attemptOnce())) {
          // Remember the request so the wait's Retry can re-attempt it.
          pendingSessionRequest.current = {
            roomId,
            gymId: owningGymId,
            gymName: owningGymName,
            request,
          };
          // Label the (possibly timed-out) Retry banner with the Gym this
          // Session will be created in; the label survives a Gym switch.
          update((s) => ({ ...s, sessionRetryGymName: owningGymName }));
          const propagated = await runWait(
            STEP.session,
            'Waiting for the Trainer Profile to propagate into Session Reservation',
            attemptOnce,
          );
          if (!propagated) {
            // Bounded wait timed out: the Trainer is still propagating.
            // waitFailed (and therefore the Retry) is kept, and the
            // pending request is remembered so the Retry re-attempts
            // the Session creation.
            setError('The Trainer Profile has not propagated to Session Reservation yet.');
            return;
          }
        }
        if (!session) {
          return;
        }
        const created = session;
        // The action succeeded (whether on the first attempt or after
        // the wait): drop any stale timeout banner/pending request so
        // the old Retry cannot re-POST and duplicate the Session, and
        // clear the stale inline error.
        pendingSessionRequest.current = null;
        update((s) => ({
          ...s,
          error: null,
          waitFailed: false,
          waitFailureStep: null,
          sessionRetryGymName: null,
          sessionId: created.id,
          // Preselect the new Session for Reserving only while the User is
          // still on its owning Gym; if they switched Gym during the wait,
          // leave the current (cleared) Reservation selection untouched.
          reservationSessionId:
            s.gymId === owningGymId ? created.id : s.reservationSessionId,
          // Tag the Session with the Gym captured at submit time (the
          // Session response omits gymId), and de-duplicate by id like the
          // Gym/Room lists.
          sessions: [
            { ...created, gymId: owningGymId },
            ...s.sessions.filter((existing) => existing.id !== created.id),
          ],
        }));
      } catch (error) {
        // A real (non-timeout) failure: no Retry banner is shown, so
        // drop the remembered request and its Gym label and surface the error.
        pendingSessionRequest.current = null;
        update((s) => ({ ...s, sessionRetryGymName: null }));
        applyError(error);
      }
    } finally {
      sessionSubmitting.current = false;
    }
  };

  const reserveSpot = async (sessionId: string): Promise<void> => {
    const participantId = state.participantId;
    if (!participantId) {
      update((s) => ({ ...s, error: 'Create a Participant Profile first.' }));
      return;
    }
    // Block a double-clicked Submit from issuing a second reservation.
    if (reservationSubmitting.current) {
      return;
    }
    reservationSubmitting.current = true;
    try {
      // Remember the in-flight reservation so the wait's Retry can
      // finish it (the Reservation is never attempted while the wait
      // runs, so re-running is safe).
      pendingReservation.current = { sessionId };
      // Wait for the Participant (created in this wizard run) to
      // appear in Session Reservation via the read endpoint
      // (GET /participants/{id}/sessions) before the reservation
      // can be made.
      try {
        const propagated = await ensureParticipantPropagated(participantId);
        if (!propagated) {
          // Timed out: keep pendingReservation for the Retry.
          setError('The Participant Profile has not propagated to Session Reservation yet.');
          return;
        }
      } catch (error) {
        // A real error from the participant probe (not a timeout):
        // surface it instead of leaving the wait silent. No Retry is
        // offered for a non-timeout failure, so drop the pending request.
        pendingReservation.current = null;
        applyError(error);
        return;
      }
      try {
        // The endpoint returns no body (204); the Session participant
        // count is refreshed from the refetched data.
        await services.session.createReservation(sessionId, { participantId });
        pendingReservation.current = null;
        update((s) => ({
          ...s,
          error: null,
          waitFailed: false,
          waitFailureStep: null,
          notice: 'Your spot in the Session is reserved.',
        }));
        await refreshAfterReservationChange(state.roomId, sessionId);
      } catch (error) {
        // The reservation POST itself failed (e.g. a duplicate): no
        // propagation Retry is pending, so drop the remembered request.
        pendingReservation.current = null;
        applyError(error);
      }
    } finally {
      reservationSubmitting.current = false;
    }
  };

  const cancelReservation = async (sessionId: string): Promise<void> => {
    dismissStaleError();
    const participantId = state.participantId;
    if (!participantId) {
      update((s) => ({ ...s, error: 'Create a Participant Profile first.' }));
      return;
    }
    try {
      // The endpoint returns no body (204) and the refetch below
      // restores the pre-reservation counts.
      await services.session.cancelReservation(participantId, sessionId);
      update((s) => ({ ...s, notice: 'Your reservation is cancelled.' }));
      await refreshAfterReservationChange(state.roomId, sessionId);
    } catch (error) {
      applyError(error);
    }
  };

  const setBrowseField = (field: BrowseFilterField, value: string): void => {
    update((s) => {
      const browse = { ...s.browse };
      browse[field] = value;
      return { ...s, browse };
    });
  };

  // Runs the Browse Sessions search for the persisted filters. The error is
  // stored on the Browse slice (inline next to the search form), not the
  // global wizard error banner, matching the step's self-contained UX.
  const searchBrowseSessions = async (): Promise<void> => {
    const { gymId, startDateTime, endDateTime, categories: categoriesInput } = state.browse;
    if (!gymId) {
      // No request is made: surface the missing selection inline next to the
      // Search control instead of silently ignoring the click (parallel to
      // the other "select a parent first" guards).
      update((s) => ({
        ...s,
        browse: { ...s.browse, error: 'Select a Gym first.' },
      }));
      return;
    }
    const query: SessionQuery = {};
    if (startDateTime) {
      query.startDateTime = startDateTime;
    }
    if (endDateTime) {
      query.endDateTime = endDateTime;
    }
    const categories = parseCsvList(categoriesInput);
    if (categories.length > 0) {
      query.categories = categories;
    }
    try {
      const results = await services.session.listSessions(gymId, query);
      update((s) => ({
        ...s,
        browse: { ...s.browse, results: results ?? [], error: null },
      }));
    } catch (error) {
      // Keep the Browse slice self-contained (its error renders next to the
      // search form, not in the global banner), but reuse the shared message
      // normalization so a generic ProblemDetails body gets a contextual
      // fallback instead of the bare "Request failed" text.
      const message =
        error instanceof ApiError
          ? errorDetail(error, 'Search failed.')
          : error instanceof Error
            ? error.message
            : 'Search failed.';
      update((s) => ({
        ...s,
        browse: { ...s.browse, results: null, error: message },
      }));
    }
  };

  const adminPending = state.adminPropagation === 'waiting' || state.adminPropagation === 'timed-out';
  const isStepBlocked = (step: number): boolean =>
    adminPending && (step === STEP.subscription || step === STEP.gym);

  const value: WizardContextValue = {
    ...state,
    adminPending,
    adminTimedOut: state.adminPropagation === 'timed-out',
    isStepBlocked,
    goTo,
    setForm,
    loadProfiles,
    loadSubscription,
    createProfile,
    createSubscription,
    createGym,
    selectGym,
    selectRoom,
    selectReservationSession,
    addTrainerToGym,
    createRoom,
    deleteRoom,
    createSession,
    reserveSpot,
    cancelReservation,
    retryWait,
    setBrowseField,
    searchBrowseSessions,
  };

  return <WizardContext.Provider value={value}>{children}</WizardContext.Provider>;
}
