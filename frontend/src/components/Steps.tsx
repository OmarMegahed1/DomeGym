import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useServices } from '../services';
import { useWizard } from '../wizard/WizardContext';
import { SUBSCRIPTION_TYPES } from '../api/types';
import type { SessionResponse, SessionQuery, SubscriptionType } from '../api/types';

const SUBSCRIPTION_CAPACITY_INFO: Record<SubscriptionType, string> = {
  Free: '1 gym, 1 room',
  Starter: '1 gym, 3 rooms',
  Pro: '3 gyms, unlimited rooms',
};

export function SignInStep() {
  const auth = useAuth();
  const wizard = useWizard();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (auth.user) {
    return (
      <section>
        <h2>Sign in</h2>
        <p>
          Signed in as {auth.user.firstName} {auth.user.lastName} ({auth.user.email})
        </p>
        <p>The wizard keeps working with your stored JWT.</p>
      </section>
    );
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      if (mode === 'register') {
        await auth.register({ firstName, lastName, email, password });
      } else {
        await auth.login({ email, password });
      }
      await wizard.loadProfiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    }
  };

  return (
    <section>
      <h2>Sign in</h2>
      <div className="mode-toggle">
        <button
          type="button"
          className={'mode-button' + (mode === 'login' ? ' active' : '')}
          onClick={() => setMode('login')}
        >
          Log in
        </button>
        <button
          type="button"
          className={'mode-button' + (mode === 'register' ? ' active' : '')}
          onClick={() => setMode('register')}
        >
          Register
        </button>
      </div>
      <form onSubmit={handleSubmit}>
        {mode === 'register' ? (
          <>
            <label>
              First name
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </label>
            <label>
              Last name
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </label>
          </>
        ) : null}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error ? <div className="form-error" role="alert">{error}</div> : null}
        <button type="submit">Submit</button>
      </form>
    </section>
  );
}

export function MyProfilesStep() {
  const wizard = useWizard();

  useEffect(() => {
    void wizard.loadProfiles();
  }, []);

  return (
    <section>
      <h2>My Profiles</h2>
      <p>
        Profile ids for your user, used by later steps:
      </p>
      <ul>
        <li>Admin Profile: {wizard.profiles.adminId ?? 'none'}</li>
        <li>Trainer Profile: {wizard.profiles.trainerId ?? 'none'}</li>
        <li>Participant Profile: {wizard.profiles.participantId ?? 'none'}</li>
      </ul>
      <button
        type="button"
        disabled={!!wizard.waiting}
        onClick={() => void wizard.createProfile('admin')}
      >
        Create Admin Profile
      </button>
      <button
        type="button"
        disabled={!!wizard.waiting}
        onClick={() => void wizard.createProfile('trainer')}
      >
        Create Trainer Profile
      </button>
      <button
        type="button"
        disabled={!!wizard.waiting}
        onClick={() => void wizard.createProfile('participant')}
      >
        Create Participant Profile
      </button>
    </section>
  );
}

export function SubscriptionStep() {
  const wizard = useWizard();
  const subscriptionType = (wizard.form.subscriptionType as SubscriptionType) ?? 'Free';

  return (
    <section>
      <h2>Subscription</h2>
      <p>Pick a Subscription Type:</p>
      <div className="mode-toggle">
        {SUBSCRIPTION_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className={'mode-button' + (subscriptionType === type ? ' active' : '')}
            onClick={() => wizard.setForm('subscriptionType', type)}
          >
            {type}
          </button>
        ))}
      </div>
      <p>Capacities: Free ({SUBSCRIPTION_CAPACITY_INFO.Free}), Starter ({SUBSCRIPTION_CAPACITY_INFO.Starter}), Pro ({SUBSCRIPTION_CAPACITY_INFO.Pro})</p>
      <button
        type="button"
        disabled={wizard.adminPending || !!wizard.waiting}
        onClick={() => void wizard.createSubscription()}
      >
        Create Subscription
      </button>
      {wizard.subscription ? (
        <p>
          Subscription created: id={wizard.subscription.id}, type={wizard.subscription.subscriptionType}
        </p>
      ) : null}
    </section>
  );
}

export function GymStep() {
  const wizard = useWizard();
  const gymName = wizard.form.gymName ?? '';

  return (
    <section>
      <h2>Gym</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void wizard.createGym(gymName);
        }}
      >
        <label>
          Gym name
          <input value={gymName} onChange={(e) => wizard.setForm('gymName', e.target.value)} />
        </label>
        <button type="submit" disabled={!!wizard.waiting}>Create Gym</button>
      </form>
      <h3>Gyms under your subscription</h3>
      <ul>
        {wizard.gyms.map((gym) => (
          <li key={gym.id}>
            {gym.name} (id: {gym.id}){' '}
            <button type="button" onClick={() => wizard.selectGym(gym.id)}>
              Select
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TrainerProfileStep() {
  const wizard = useWizard();
  return (
    <section>
      <h2>Trainer Profile</h2>
      <p>Trainer Profile id: {wizard.profiles.trainerId ?? 'none'}</p>
      <button
        type="button"
        disabled={!!wizard.waiting}
        onClick={() => void wizard.createProfile('trainer')}
      >
        Create Trainer Profile
      </button>
    </section>
  );
}

export function ParticipantProfileStep() {
  const wizard = useWizard();
  return (
    <section>
      <h2>Participant Profile</h2>
      <p>Participant Profile id: {wizard.profiles.participantId ?? 'none'}</p>
      <button
        type="button"
        disabled={!!wizard.waiting}
        onClick={() => void wizard.createProfile('participant')}
      >
        Create Participant Profile
      </button>
    </section>
  );
}

export function AddTrainerStep() {
  const wizard = useWizard();
  const gym = wizard.gyms.find((item) => item.id === wizard.gymId);
  return (
    <section>
      <h2>Add Trainer to Gym</h2>
      <p>Gym: {gym ? gym.name : 'none'}</p>
      <p>Trainer Profile id: {wizard.profiles.trainerId ?? 'none'}</p>
      <button
        type="button"
        disabled={!!wizard.waiting}
        onClick={() => void wizard.addTrainerToGym()}
      >
        Add Trainer to Gym
      </button>
    </section>
  );
}

export function RoomStep() {
  const wizard = useWizard();
  const roomName = wizard.form.roomName ?? '';
  return (
    <section>
      <h2>Room</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void wizard.createRoom(roomName);
        }}
      >
        <label>
          Room name
          <input value={roomName} onChange={(e) => wizard.setForm('roomName', e.target.value)} />
        </label>
        <button type="submit" disabled={!!wizard.waiting}>Create Room</button>
      </form>
      <h3>Rooms of the selected Gym</h3>
      <ul>
        {wizard.rooms.map((room) => {
          const isSelected = room.id === wizard.roomId;
          return (
            <li key={room.id} className={isSelected ? 'room-item selected' : undefined}>
              {room.name} (id: {room.id}){isSelected ? ' (selected)' : ''}{' '}
              <button type="button" onClick={() => wizard.selectRoom(room.id)}>
                Select
              </button>
              <button type="button" onClick={() => void wizard.deleteRoom(room.id)}>
                Delete
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SessionStep() {
  const wizard = useWizard();
  // The six form fields live in the wizard's in-memory `form` state (like
  // the Gym/Room name fields), so navigating away and back remounts this
  // step without discarding the entered values (story 45). The values do
  // not survive a full page reload (only the auth JWT is persisted).
  const name = wizard.form.sessionName ?? '';
  const description = wizard.form.sessionDescription ?? '';
  const maxParticipants = wizard.form.sessionMaxParticipants ?? '1';
  const startDateTime = wizard.form.sessionStartDateTime ?? '';
  const endDateTime = wizard.form.sessionEndDateTime ?? '';
  const categoriesInput = wizard.form.sessionCategories ?? '';

  const selectedRoom = wizard.rooms.find((room) => room.id === wizard.roomId);
  const trainerId = wizard.profiles.trainerId ?? null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const categories = categoriesInput
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    await wizard.createSession({
      name,
      description,
      maxParticipants: Number.parseInt(maxParticipants, 10) || 1,
      startDateTime,
      endDateTime,
      categories,
    });
  };

  return (
    <section>
      <h2>Session</h2>
      <p>Room: {selectedRoom ? selectedRoom.name : 'none'} (derived from the selected Room)</p>
      <p>Trainer id: {trainerId ?? 'none'} (derived from your Trainer Profile)</p>
      <form onSubmit={handleSubmit}>
        <label>
          Name
          <input value={name} onChange={(e) => wizard.setForm('sessionName', e.target.value)} />
        </label>
        <label>
          Description
          <input value={description} onChange={(e) => wizard.setForm('sessionDescription', e.target.value)} />
        </label>
        <label>
          Maximum participants
          <input
            type="number"
            value={maxParticipants}
            onChange={(e) => wizard.setForm('sessionMaxParticipants', e.target.value)}
          />
        </label>
        <label>
          Start date-time
          <input
            type="datetime-local"
            value={startDateTime}
            onChange={(e) => wizard.setForm('sessionStartDateTime', e.target.value)}
          />
        </label>
        <label>
          End date-time
          <input
            type="datetime-local"
            value={endDateTime}
            onChange={(e) => wizard.setForm('sessionEndDateTime', e.target.value)}
          />
        </label>
        <label>
          Categories (comma separated)
          <input value={categoriesInput} onChange={(e) => wizard.setForm('sessionCategories', e.target.value)} />
        </label>
        <button type="submit" disabled={!!wizard.waiting}>Create Session</button>
      </form>
      <h3>Created session</h3>
      {wizard.sessionId
        ? (() => {
            const session = wizard.sessions.find((item) => item.id === wizard.sessionId);
            if (!session) {
              return <p>Session id: {wizard.sessionId}</p>;
            }
            return (
              <ul>
                <li>Session id: {session.id}</li>
                <li>{session.name}</li>
                <li>Description: {session.description}</li>
                <li>Participants: {session.numParticipants} / {session.maxParticipants}</li>
                <li>Start: {session.startDateTime}</li>
                <li>End: {session.endDateTime}</li>
                <li>Categories: {session.categories.join(', ')}</li>
              </ul>
            );
          })()
        : null}
    </section>
  );
}

export function ReservationStep() {
  const wizard = useWizard();
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const sessions = wizard.sessions;
  const selectedSession = sessions.find((item) => item.id === selectedSessionId);

  return (
    <section>
      <h2>Reservation</h2>
      <p>Participant Profile id: {wizard.profiles.participantId ?? 'none'}</p>
      <label>
        Session
        <select
          value={selectedSessionId}
          onChange={(e) => setSelectedSessionId(e.target.value)}
        >
          <option value="">Select a session</option>
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.name} ({session.numParticipants}/{session.maxParticipants})
            </option>
          ))}
        </select>
      </label>
      {selectedSession ? (
        <p>
          Participants: {selectedSession.numParticipants} / {selectedSession.maxParticipants}
        </p>
      ) : null}
      <h3>Sessions you have reserved</h3>
      {wizard.participantSessions.length > 0 ? (
        <ul>
          {wizard.participantSessions.map((session) => (
            <li key={session.id}>{`${session.name} (participants: ${session.numParticipants}/${session.maxParticipants})`}</li>
          ))}
        </ul>
      ) : (
        <p>No reserved sessions yet.</p>
      )}
      {selectedSessionId ? (
        <button
          type="button"
          disabled={!!wizard.waiting}
          onClick={() => void wizard.reserveSpot(selectedSessionId)}
        >
          Reserve a Spot
        </button>
      ) : null}
      {selectedSession ? (
        <button type="button" onClick={() => void wizard.cancelReservation(selectedSession.id)}>
          Cancel reservation
        </button>
      ) : null}
    </section>
  );
}

export function SessionsBrowseStep() {
  const services = useServices();
  const wizard = useWizard();
  const [gymId, setGymId] = useState('');
  const [startDateTime, setStartDateTime] = useState('');
  const [endDateTime, setEndDateTime] = useState('');
  const [categoriesInput, setCategoriesInput] = useState('');
  const [results, setResults] = useState<SessionResponse[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (!gymId) {
      return;
    }
    const query: SessionQuery = {};
    if (startDateTime) {
      query.startDateTime = startDateTime;
    }
    if (endDateTime) {
      query.endDateTime = endDateTime;
    }
    const categories = categoriesInput
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (categories.length > 0) {
      query.categories = categories;
    }
    try {
      const sessions = await services.session.listSessions(gymId, query);
      setResults(sessions ?? []);
      setError(null);
    } catch (searchError) {
      setResults(null);
      setError(
        searchError instanceof Error ? searchError.message : 'Search failed.',
      );
    }
  };

  return (
    <section>
      <h2>Browse Sessions</h2>
      <label>
        Gym
        <select value={gymId} onChange={(e) => setGymId(e.target.value)}>
          <option value="">Select a gym</option>
          {wizard.gyms.map((gym) => (
            <option key={gym.id} value={gym.id}>
              {gym.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Start date-time
        <input type="datetime-local" value={startDateTime} onChange={(e) => setStartDateTime(e.target.value)} />
      </label>
      <label>
        End date-time
        <input type="datetime-local" value={endDateTime} onChange={(e) => setEndDateTime(e.target.value)} />
      </label>
      <label>
        Categories (comma separated)
        <input value={categoriesInput} onChange={(e) => setCategoriesInput(e.target.value)} />
      </label>
      <button type="button" onClick={() => void search()}>
        Search
      </button>
      {error ? <div className="form-error" role="alert">{error}</div> : null}
      {results ? (
        <ul>
          {results.map((session) => (
            <li key={session.id}>
              {session.name} (participants: {session.numParticipants}/{session.maxParticipants})
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
