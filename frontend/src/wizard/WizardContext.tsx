import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, readStoredAuth } from '../api/http';
import { useServices } from '../services';
import { SUBSCRIPTION_TYPES, isValidSessionCategory } from '../api/types';
import type {
  GymResponse,
  ProfileIds,
  RoomResponse,
  SessionResponse,
  SubscriptionResponse,
  SubscriptionType,
} from '../api/types';
import { waitFor, PropagationTimeoutError } from './wait';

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
  trainerProfile: STEP_TITLES.indexOf('Trainer Profile'),
  participantProfile: STEP_TITLES.indexOf('Participant Profile'),
  room: STEP_TITLES.indexOf('Room'),
};

export type ProfileKind = 'admin' | 'trainer' | 'participant';

export type AdminPropagation = 'unknown' | 'waiting' | 'ready' | 'timed-out';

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
  sessions: SessionResponse[];
  // Sessions the Participant has reserved (refreshed from
  // GET /participants/{participantId}/sessions).
  participantSessions: SessionResponse[];
  sessionId: string | null;
  error: string | null;
  notice: string | null;
  waiting: string | null;
  waitFailed: boolean;
  // The step whose cross-service wait timed out. Drives the Retry button so
  // it retries the wait that actually failed, not whatever step is open.
  waitFailureStep: number | null;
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
  addTrainerToGym: () => Promise<void>;
  createRoom: (name: string) => Promise<void>;
  deleteRoom: (roomId: string) => Promise<void>;
  createSession: (values: CreateSessionValues) => Promise<void>;
  reserveSpot: (sessionId: string) => Promise<void>;
  cancelReservation: (sessionId: string) => Promise<void>;
  ensureRoomSynced: (roomId: string | null) => Promise<boolean>;
  ensureTrainerSynced: (trainerId: string | null) => Promise<boolean>;
  ensureParticipantSynced: (participantId: string | null) => Promise<boolean>;
  retryWait: () => Promise<void>;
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
  error: null,
  notice: null,
  waiting: null,
  waitFailed: false,
  waitFailureStep: null,
};

const PROFILE_LABELS = {
  admin: 'Admin Profile',
  trainer: 'Trainer Profile',
  participant: 'Participant Profile',
} as const;

const WizardContext = createContext<WizardContextValue | null>(null);

function errorDetail(error: ApiError, fallback: string): string {
  return error.message && error.message !== 'Request failed' ? error.message : fallback;
}

/**
 * Validates the Session form values before any API call: the name is
 * required, the date-times must be present, on the same day, with the
 * start before the end, and every category must be a known
 * SessionCategory. Returns an inline error message, or null when valid.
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
  if (start.getTime() >= end.getTime() || start.toDateString() !== end.toDateString()) {
    return 'Invalid date and time.';
  }
  const invalidCategories = values.categories.filter((category) => !isValidSessionCategory(category));
  if (invalidCategories.length > 0) {
    return `Invalid category: ${invalidCategories.join(', ')}.`;
  }
  return null;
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
  // Profile ids whose cross-service sync already completed, so that the
  // same id is never waited for twice.
  const syncedIds = useRef(new Set<string>());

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
      } else {
        update((s) => ({ ...s, waiting: null }));
      }
      return false;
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
        // Wait for the loaded Trainer/Participant Profile ids to appear
        // in the Session Reservation id projections.
        if (ids.trainerId) {
          await ensureTrainerSynced(ids.trainerId);
        }
        if (ids.participantId) {
          await ensureParticipantSynced(ids.participantId);
        }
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

  // Shared shape for "a Profile id must appear in a Session Reservation id
  // projection before the dependent step can proceed".
  const ensureIdSynced = async (
    step: number,
    label: string,
    id: string | null,
    listIds: () => Promise<string[] | null | undefined>,
  ): Promise<boolean> => {
    if (!id || syncedIds.current.has(id)) {
      return true;
    }
    const synced = await runWait(step, `Waiting for the ${label} to sync`, async () => {
      const ids = await listIds();
      return (ids ?? []).includes(id);
    });
    if (synced) {
      syncedIds.current.add(id);
    }
    return synced;
  };

  const ensureTrainerSynced = async (trainerId: string | null): Promise<boolean> => {
    return ensureIdSynced(STEP.trainerProfile, 'Trainer Profile', trainerId, () =>
      services.session.listTrainerIds(),
    );
  };

  const ensureParticipantSynced = async (participantId: string | null): Promise<boolean> => {
    return ensureIdSynced(STEP.participantProfile, 'Participant Profile', participantId, () =>
      services.session.listParticipantIds(),
    );
  };

  const retryWait = async (): Promise<void> => {
    update((s) => ({ ...s, waitFailed: false }));
    const retryTasks: Record<number, () => Promise<unknown>> = {
      [STEP.subscription]: async () => {
        // Re-attempt Subscription creation (the Admin Profile may have
        // propagated since the previous attempt).
        await createSubscription();
      },
      [STEP.trainerProfile]: () => ensureTrainerSynced(state.trainerId),
      [STEP.participantProfile]: () => ensureParticipantSynced(state.participantId),
      [STEP.room]: () => ensureRoomSynced(state.roomId),
    };
    const retryTask = retryTasks[state.step];
    if (retryTask) {
      await retryTask();
    }
  };

  const createProfile = async (kind: ProfileKind): Promise<void> => {
    const user = readStoredAuth();
    if (!user) {
      update((s) => ({ ...s, error: 'You must be signed in first.' }));
      return;
    }
    const existing: string | undefined =
      kind === 'admin'
        ? state.profiles.adminId
        : kind === 'trainer'
          ? state.profiles.trainerId
          : state.profiles.participantId;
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
      const nextProfiles = { ...state.profiles, [kind]: response.id };
      const patch: Partial<WizardState> = { profiles: nextProfiles };
      if (kind === 'trainer') {
        patch.trainerId = response.id;
      }
      if (kind === 'participant') {
        patch.participantId = response.id;
      }
      update((s) => ({ ...s, ...patch }));
      // Re-read the profile ids: the profile list endpoint is the source of
      // truth for later steps, and this also supersedes any stale in-flight
      // listing from before the profile was created.
      await loadProfiles();
      if (kind === 'trainer') {
        await ensureTrainerSynced(response.id);
      }
      if (kind === 'participant') {
        await ensureParticipantSynced(response.id);
      }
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
    // Gym Management; that 404 is the signal that propagation is pending.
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
      const ok = await runWait(
        STEP.subscription,
        'Waiting for the Admin Profile to propagate to Gym Management',
        async () => {
          result = await attempt();
          return result !== undefined;
        },
      );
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
      update((s) => ({ ...s, gyms: [...s.gyms, gym], gymId: gym.id }));
      await refreshGymData();
    } catch (error) {
      applyError(error);
    }
  };

  const selectGym = (id: string): void => {
    update((s) => ({ ...s, gymId: id }));
  };

  const addTrainerToGym = async (): Promise<void> => {
    if (!state.gymId || !state.trainerId) {
      update((s) => ({ ...s, error: 'Select a Gym and a Trainer Profile first.' }));
      return;
    }
    // The Trainer Profile must have propagated into Session
    // Reservation before the Trainer can be scheduled in a Session there.
    if (!(await ensureTrainerSynced(state.trainerId))) {
      setError('Your Trainer Profile has not appeared in Session Reservation yet.');
      return;
    }
    try {
      // 200 with an empty body is a success (uniform success rule).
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

  const refreshRooms = async (): Promise<void> => {
    if (!state.gymId) {
      return;
    }
    try {
      const rooms = await services.session.listRooms(state.gymId);
      update((s) => ({ ...s, rooms: rooms ?? [] }));
    } catch {
      // best-effort refresh
    }
  };

  const ensureRoomSynced = async (roomId: string | null): Promise<boolean> => {
    if (!roomId) {
      return true;
    }
    return runWait(STEP.room, 'Waiting for the Room to sync', async () => {
      const gymId = state.gymId;
      if (!gymId) {
        return false;
      }
      const rooms = await services.session.listRooms(gymId);
      return (rooms ?? []).some((room) => room.id === roomId);
    });
  };

  const createRoom = async (name: string): Promise<void> => {
    if (!state.gymId) {
      update((s) => ({ ...s, error: 'Select a Gym first.' }));
      return;
    }
    if (!name.trim()) {
      update((s) => ({ ...s, error: 'Room name is required.' }));
      return;
    }
    try {
      const room = await services.gym.createRoom(state.gymId, { name: name.trim() });
      if (!room) {
        throw new ApiError(500, 'Room creation failed');
      }
      update((s) => ({ ...s, rooms: [...s.rooms, room] }));
      update((s) => ({ ...s, roomId: room.id }));
      // Wait until the Room appears in the Session Reservation room list.
      // runWait sets waitFailed on timeout.
      const synced = await ensureRoomSynced(room.id);
      if (synced) {
        await refreshRooms();
      }
    } catch (error) {
      applyError(error);
    }
  };

  const deleteRoom = async (roomId: string): Promise<void> => {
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
      await refreshRooms();
    } catch (error) {
      applyError(error);
    }
  };

  const refreshSessions = async (): Promise<void> => {
    if (!state.gymId) {
      return;
    }
    try {
      const sessions = await services.session.listSessions(state.gymId);
      update((s) => ({ ...s, sessions: sessions ?? [] }));
    } catch {
      // best-effort refresh
    }
  };

  const createSession = async (values: CreateSessionValues): Promise<void> => {
    if (!state.roomId || !state.trainerId) {
      update((s) => ({
        ...s,
        error: 'Select a Room and a Trainer Profile (trainer id is derived from your Trainer Profile).',
      }));
      return;
    }
    const validationError = validateSessionInput(values);
    if (validationError) {
      setError(validationError);
      return;
    }
    // The Room must have propagated into Session Reservation and the
    // Trainer Profile must have propagated before the Session can be
    // scheduled (the service looks both records up).
    if (!(await ensureRoomSynced(state.roomId))) {
      setError('The selected Room has not appeared in Session Reservation yet.');
      return;
    }
    if (!(await ensureTrainerSynced(state.trainerId))) {
      setError('Your Trainer Profile has not appeared in Session Reservation yet.');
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
    try {
      const session = await services.session.createSession(state.roomId, request);
      if (!session) {
        throw new ApiError(500, 'Session creation failed');
      }
      update((s) => ({ ...s, sessionId: session.id, sessions: [session, ...s.sessions] }));
    } catch (error) {
      applyError(error);
    }
  };

  const reserveSpot = async (sessionId: string): Promise<void> => {
    const participantId = state.participantId;
    if (!participantId) {
      update((s) => ({ ...s, error: 'Create a Participant Profile first.' }));
      return;
    }
    // The Participant Profile must have propagated into Session
    // Reservation before a reservation can be made.
    if (!(await ensureParticipantSynced(participantId))) {
      setError('Your Participant Profile has not appeared in Session Reservation yet.');
      return;
    }
    try {
      // The endpoint returns no body (204); a success with no created
      // entity means we must refetch the session to refresh the
      // participant count.
      await services.session.createReservation(sessionId, { participantId });
      update((s) => ({ ...s, notice: 'Your spot in the Session is reserved.' }));
      if (state.roomId) {
        const session = await services.session.getSession(state.roomId, sessionId);
        if (session) {
          update((s) => ({
            ...s,
            sessions: s.sessions.map((item) => (item.id === session.id ? session : item)),
          }));
        }
      }
      await refreshSessions();
      await refreshParticipantSessions();
    } catch (error) {
      applyError(error);
    }
  };

  const cancelReservation = async (sessionId: string): Promise<void> => {
    const participantId = state.participantId;
    if (!participantId) {
      update((s) => ({ ...s, error: 'Create a Participant Profile first.' }));
      return;
    }
    // The Participant Profile must have propagated into Session
    // Reservation before a reservation can be cancelled.
    if (!(await ensureParticipantSynced(participantId))) {
      setError('Your Participant Profile has not appeared in Session Reservation yet.');
      return;
    }
    try {
      await services.session.cancelReservation(participantId, sessionId);
      update((s) => ({ ...s, notice: 'Your reservation is cancelled.' }));
      if (state.roomId) {
        const session = await services.session.getSession(state.roomId, sessionId);
        if (session) {
          update((s) => ({
            ...s,
            sessions: s.sessions.map((item) => (item.id === session.id ? session : item)),
          }));
        }
      }
      await refreshSessions();
      await refreshParticipantSessions();
    } catch (error) {
      applyError(error);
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
    addTrainerToGym,
    createRoom,
    deleteRoom,
    createSession,
    reserveSpot,
    cancelReservation,
    ensureRoomSynced,
    ensureTrainerSynced,
    ensureParticipantSynced,
    retryWait,
  };

  return <WizardContext.Provider value={value}>{children}</WizardContext.Provider>;
}
