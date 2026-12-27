import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, readStoredAuth } from '../api/http';
import { useServices } from '../services';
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

export interface WizardState {
  step: number;
  form: Record<string, string>;
  profiles: ProfileIds;
  subscription: SubscriptionResponse | null;
  gyms: GymResponse[];
  gymId: string | null;
  rooms: RoomResponse[];
  roomId: string | null;
  trainerId: string | null;
  participantId: string | null;
  sessions: SessionResponse[];
  sessionId: string | null;
  error: string | null;
  notice: string | null;
  waiting: string | null;
  waitFailed: boolean;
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
  goTo: (step: number) => void;
  setForm: (key: string, value: string) => void;
  loadProfiles: () => Promise<void>;
  loadSubscription: () => Promise<void>;
  createProfile: (kind: 'admin' | 'trainer' | 'participant') => Promise<void>;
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
  subscription: null,
  gyms: [],
  gymId: null,
  rooms: [],
  roomId: null,
  trainerId: null,
  participantId: null,
  sessions: [],
  sessionId: null,
  error: null,
  notice: null,
  waiting: null,
  waitFailed: false,
};

const WizardContext = createContext<WizardContextValue | null>(null);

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

  const runWait = async (
    description: string,
    predicate: () => Promise<boolean> | boolean,
  ): Promise<boolean> => {
    update((s) => ({ ...s, waiting: description, waitFailed: false }));
    try {
      await waitFor(predicate);
      update((s) => ({ ...s, waiting: null }));
      return true;
    } catch (error) {
      if (error instanceof PropagationTimeoutError) {
        update((s) => ({ ...s, waiting: null, waitFailed: true }));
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

  const loadProfiles = async (): Promise<void> => {
    const user = readStoredAuth();
    if (!user) {
      return;
    }
    try {
      const ids = await services.user.listProfiles(user.id);
      if (ids) {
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

  const ensureTrainerSynced = async (trainerId: string | null): Promise<boolean> => {
    if (!trainerId) {
      return true;
    }
    return runWait('Waiting for the Trainer Profile to sync', async () => {
      const ids = await services.session.listTrainerIds();
      return (ids ?? []).includes(trainerId as string);
    });
  };

  const ensureParticipantSynced = async (participantId: string | null): Promise<boolean> => {
    if (!participantId) {
      return true;
    }
    return runWait('Waiting for the Participant Profile to sync', async () => {
      const ids = await services.session.listParticipantIds();
      return (ids ?? []).includes(participantId as string);
    });
  };

  const retryWait = async (): Promise<void> => {
    const retryTasks: Record<number, () => Promise<unknown>> = {
      2: async () => {
        // Re-attempt Subscription creation (the Admin Profile may have
        // propagated since the previous attempt).
        await createSubscription();
      },
      4: () => ensureTrainerSynced(state.trainerId),
      5: () => ensureParticipantSynced(state.participantId),
      7: () => ensureRoomSynced(state.roomId),
    };
    const retryTask = retryTasks[state.step];
    if (retryTask) {
      await retryTask();
    }
  };

  const createProfile = async (kind: 'admin' | 'trainer' | 'participant'): Promise<void> => {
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
      if (kind === 'trainer') {
        await ensureTrainerSynced(response.id);
      }
      if (kind === 'participant') {
        await ensureParticipantSynced(response.id);
      }
    } catch (error) {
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
    const adminId = state.profiles.adminId as string;

    const attempt = async (): Promise<SubscriptionResponse | undefined> => {
      try {
        return await services.gym.createSubscription({ subscriptionType, adminId });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          // Admin not found: the Admin record has not propagated yet.
          return undefined;
        }
        throw error;
      }
    };

    let result: SubscriptionResponse | undefined;
    try {
      result = await attempt();
    } catch (error) {
      applyError(error);
      return;
    }
    if (!result) {
      const ok = await runWait('Waiting for the Admin Profile to propagate', async () => {
        result = await attempt();
        return result !== undefined;
      });
      if (!ok || !result) {
        update((s) => ({
          ...s,
          error: 'Could not create a Subscription: Admin not found (propagation timed out).',
        }));
        return;
      }
    }
    update((s) => ({ ...s, subscription: result ?? null }));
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
    return runWait('Waiting for the Room to sync', async () => {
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
    if (!values.name.trim()) {
      update((s) => ({ ...s, error: 'Session name is required.' }));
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

  const refreshParticipantSessions = async (): Promise<void> => {
    if (!state.participantId) {
      return;
    }
    try {
      const sessions = await services.session.listParticipantSessions(state.participantId);
      update((s) => ({ ...s, sessions: sessions ?? [] }));
    } catch {
      // best-effort refresh
    }
  };

  const reserveSpot = async (sessionId: string): Promise<void> => {
    const participantId = state.participantId;
    if (!participantId) {
      update((s) => ({ ...s, error: 'Create a Participant Profile first.' }));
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
    try {
      await services.session.cancelReservation(participantId, sessionId);
      update((s) => ({
        ...s,
        notice: 'Your reservation is cancelled.',
        sessionId: null,
      }));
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

  const value: WizardContextValue = {
    ...state,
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
