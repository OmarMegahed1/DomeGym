import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth } from '../test/testUtils';
import { ApiError } from '../api/http';
import { setWaitConfig } from '../wizard/wait';

describe('Admin Profile and Subscription', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 5, timeoutMs: 100 });
    window.localStorage.clear();
    seedAuth();
  });

  it('creates an Admin Profile for the signed-in User and reads its id from the profile list endpoint', async () => {
    const services = createFakeServices();
    let persistedAdminId: string | undefined;
    asMock(services.user.listProfiles).mockImplementation(async () => ({
      adminId: persistedAdminId,
      participantId: 'participant-1',
      trainerId: 'trainer-1',
    }));
    asMock(services.user.createAdminProfile).mockImplementation(async (userId: string) => {
      expect(userId).toBe('user-1');
      persistedAdminId = 'admin-created';
      return { id: 'admin-created' };
    });

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    expect(await screen.findByText(/Admin Profile: none/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    expect(await screen.findByText(/Admin Profile: admin-created/)).toBeInTheDocument();
    expect(services.user.listProfiles).toHaveBeenCalledWith('user-1');
    expect(services.user.createAdminProfile).toHaveBeenCalledWith('user-1');
  });

  it('shows an inline conflict error when creating a duplicate Admin Profile', async () => {
    const services = createFakeServices();
    asMock(services.user.listProfiles).mockResolvedValue({});
    asMock(services.user.createAdminProfile).mockRejectedValue(
      new ApiError(409, 'Request failed'),
    );

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    expect(await screen.findByText(/conflict/i)).toBeInTheDocument();
  });

  it('explains a 403 token/userId mismatch inline', async () => {
    const services = createFakeServices();
    asMock(services.user.listProfiles).mockResolvedValue({});
    asMock(services.user.createAdminProfile).mockRejectedValue(
      new ApiError(403, 'You are not authorized to create an admin profile for this user'),
    );

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    expect(await screen.findByText(/token.*user id|user id.*token/i)).toBeInTheDocument();
    expect(screen.getByText(/You are not authorized/)).toBeInTheDocument();
  });

  it('waits for the Admin record to propagate while creating a Subscription, then disables the next steps', async () => {
    const services = createFakeServices();
    let resolveSubscription!: (value: { id: string; subscriptionType: string }) => void;
    const propagated = new Promise<{ id: string; subscriptionType: string }>((resolve) => {
      resolveSubscription = resolve;
    });
    let firstCall = true;
    asMock(services.gym.createSubscription).mockImplementation(async () => {
      if (firstCall) {
        firstCall = false;
        throw new ApiError(404, 'Admin not found');
      }
      return await propagated;
    });

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(
      await screen.findByText(/Waiting for the Admin Profile to propagate/),
    ).toBeInTheDocument();
    // While the Admin record has not propagated, the Subscription step and
    // the next step are disabled.
    expect(screen.getByRole('button', { name: /3\. Subscription/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /4\. Gym/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create Subscription' })).toBeDisabled();
    expect(services.gym.createSubscription).toHaveBeenCalledTimes(2);

    resolveSubscription({ id: 'sub-1', subscriptionType: 'Pro' });
    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for the Admin Profile to propagate/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3\. Subscription/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /4\. Gym/ })).toBeEnabled();
  });

  it('offers a retry when waiting for the Admin record times out', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(404, 'Admin not found'),
    );

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Could not create a Subscription: Admin not found/)).toBeInTheDocument();
    expect(await screen.findByText(/Propagation timed out/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3\. Subscription/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /4\. Gym/ })).toBeDisabled();

    asMock(services.gym.createSubscription).mockResolvedValue({ id: 'sub-1', subscriptionType: 'Pro' });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
    expect(screen.queryByText(/Propagation timed out/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /3\. Subscription/ })).toBeEnabled();
  });

  it('creates a Subscription with the chosen Subscription Type and Admin id and displays it', async () => {
    const services = createFakeServices();
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Starter' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Subscription created: id=sub-1, type=Starter/)).toBeInTheDocument();
    expect(services.gym.createSubscription).toHaveBeenCalledWith({
      subscriptionType: 'Starter',
      adminId: 'admin-1',
    });
  });

  it('shows an inline error for an invalid Subscription Type', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(400, 'Request failed'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Invalid Subscription Type/i)).toBeInTheDocument();
  });

  it('shows an inline error when the Admin record never propagates', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(404, 'Admin not found'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Admin not found/)).toBeInTheDocument();
  });

  it('shows an inline error when the Admin already has a Subscription', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(409, 'Admin already has active subscription'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Admin already has active subscription/i)).toBeInTheDocument();
  });

  it('displays the existing Subscription when creation is refused as a duplicate', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(409, 'Admin already has active subscription'),
    );
    // The mount-time fetch finds no Subscription yet; the refetch after the
    // 409 finds the one the Admin already holds.
    let listCalls = 0;
    asMock(services.gym.listSubscriptions).mockImplementation(async () => {
      listCalls += 1;
      return listCalls > 1 ? [{ id: 'sub-1', subscriptionType: 'Pro' }] : [];
    });
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Admin already has active subscription/i)).toBeInTheDocument();
    // The existing Subscription is displayed in-session, not only after a reload.
    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
  });

  it('does not start a propagation wait when Trainer/Participant Profiles are created', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(404, 'Admin not found'),
    );
    // Only the Admin Profile exists: creating Trainer/Participant
    // Profiles must not start any propagation wait (the waits run
    // only at dependent actions, and only for ids created in this
    // wizard run).
    asMock(services.user.listProfiles).mockResolvedValue({ adminId: 'admin-1' });
    asMock(services.user.createTrainerProfile).mockResolvedValue({ id: 'trainer-created' });
    asMock(services.user.createParticipantProfile).mockResolvedValue({ id: 'participant-created' });

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Pro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    expect(
      await screen.findByText(/Propagation timed out while waiting for the Admin Profile/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /5\. Trainer Profile/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Trainer Profile' }));
    expect(services.user.createTrainerProfile).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /6\. Participant Profile/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Participant Profile' }));
    expect(services.user.createParticipantProfile).toHaveBeenCalled();

    // No propagation wait was started by the profile creations, so
    // no Trainer/Participant sync wait message appears.
    expect(
      screen.queryByText(/Waiting for the (Trainer|Participant) Profile to propagate/),
    ).not.toBeInTheDocument();
    // The participant sessions read endpoint is only probed when a
    // reservation is being created: it must not be called merely
    // because a Participant Profile was created.
    expect(services.session.listParticipantSessions).not.toHaveBeenCalled();
  });
});
