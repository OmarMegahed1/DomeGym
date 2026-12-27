import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
import { ApiError } from '../api/http';
import { setWaitConfig } from '../wizard/wait';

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

function asServiceMock(fn: unknown): ReturnType<typeof vi.fn> {
  return fn as ReturnType<typeof vi.fn>;
}

function seedAuth() {
  window.localStorage.setItem(
    'domegym.auth',
    JSON.stringify({ id: 'user-1', firstName: 'Test', lastName: 'User', email: 'test@example.com', token: 'token-1' }),
  );
}

describe('Admin Profile and Subscription', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 5, timeoutMs: 100 });
    window.localStorage.clear();
    seedAuth();
  });

  it('creates an Admin Profile for the signed-in User and reads its id from the profile list endpoint', async () => {
    const services = createFakeServices();
    let persistedAdminId: string | undefined;
    asServiceMock(services.user.listProfiles).mockImplementation(async () => ({
      adminId: persistedAdminId,
      participantId: 'participant-1',
      trainerId: 'trainer-1',
    }));
    asServiceMock(services.user.createAdminProfile).mockImplementation(async (userId: string) => {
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
    asServiceMock(services.user.listProfiles).mockResolvedValue({});
    asServiceMock(services.user.createAdminProfile).mockRejectedValue(
      new ApiError(409, 'Request failed'),
    );

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Admin Profile' }));
    expect(await screen.findByText(/conflict/i)).toBeInTheDocument();
  });

  it('explains a 403 token/userId mismatch inline', async () => {
    const services = createFakeServices();
    asServiceMock(services.user.listProfiles).mockResolvedValue({});
    asServiceMock(services.user.createAdminProfile).mockRejectedValue(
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
    asServiceMock(services.gym.createSubscription).mockImplementation(async () => {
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
    asServiceMock(services.gym.createSubscription).mockRejectedValue(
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

    asServiceMock(services.gym.createSubscription).mockResolvedValue({ id: 'sub-1', subscriptionType: 'Pro' });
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
    asServiceMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(400, 'Request failed'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Invalid Subscription Type/i)).toBeInTheDocument();
  });

  it('shows an inline error when the Admin record never propagates', async () => {
    const services = createFakeServices();
    asServiceMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(404, 'Admin not found'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Admin not found/)).toBeInTheDocument();
  });

  it('shows an inline error when the Admin already has a Subscription', async () => {
    const services = createFakeServices();
    asServiceMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(409, 'Admin already has active subscription'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));

    expect(await screen.findByText(/Admin already has active subscription/i)).toBeInTheDocument();
  });

  it('displays the existing Subscription when creation is refused as a duplicate', async () => {
    const services = createFakeServices();
    asServiceMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(409, 'Admin already has active subscription'),
    );
    // The mount-time fetch finds no Subscription yet; the refetch after the
    // 409 finds the one the Admin already holds.
    let listCalls = 0;
    asServiceMock(services.gym.listSubscriptions).mockImplementation(async () => {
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

  it('clears a stale Admin propagation timeout banner when a new wait starts', async () => {
    const services = createFakeServices();
    asServiceMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(404, 'Admin not found'),
    );
    asServiceMock(services.user.listProfiles).mockResolvedValue({ adminId: 'admin-1' });
    asServiceMock(services.user.createTrainerProfile).mockResolvedValue({ id: 'trainer-created' });
    // The created Trainer Profile never appears in the id projection, so the
    // Trainer wait times out too; the point is that it replaces the stale
    // Admin timeout banner while it is in flight.
    asServiceMock(services.session.listTrainerIds).mockResolvedValue([]);

    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    expect(
      await screen.findByText(/Propagation timed out while waiting for the Admin Profile/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /5\. Trainer Profile/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Trainer Profile' }));

    expect(await screen.findByText(/Waiting for the Trainer Profile to sync/)).toBeInTheDocument();
    expect(
      screen.queryByText(/while waiting for the Admin Profile to appear/),
    ).not.toBeInTheDocument();
  });
});
