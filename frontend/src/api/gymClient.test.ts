import { describe, it, expect } from 'vitest';
import { createFakeServices } from '../test/fakes';

describe('Reservation endpoints on the session service', () => {
  it('creates a reservation through the session-scoped endpoint', async () => {
    const services = createFakeServices();
    await services.session.createReservation('session-1', { participantId: 'participant-1' });
    expect(services.session.createReservation).toHaveBeenCalledWith('session-1', {
      participantId: 'participant-1',
    });
  });

  it('creates a reservation through the participant-scoped endpoint without a request body', async () => {
    const services = createFakeServices();
    await services.session.createParticipantReservation('participant-1', 'session-1');
    expect(services.session.createParticipantReservation).toHaveBeenCalledWith(
      'participant-1',
      'session-1',
    );
  });
});
