import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock, seedAuth } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

describe('resume and inline errors', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 500 });
    seedAuth();
  });

  it('restores an existing Subscription instead of creating a duplicate', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    expect(await screen.findByText(/Subscription created: id=sub-1, type=Pro/)).toBeInTheDocument();
    expect(asMock(services.gym.createSubscription)).not.toHaveBeenCalled();
  });

  it('shows an inline error when subscription creation fails', async () => {
    const services = createFakeServices();
    asMock(services.gym.createSubscription).mockRejectedValue(
      new ApiError(409, 'Already has a Subscription'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /2\. My Profiles/ }));
    expect(await screen.findByText(/Admin Profile: admin-1/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /3\. Subscription/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create Subscription' }));
    expect(await screen.findByText('Already has a Subscription')).toBeInTheDocument();
  });

  it('restores the signed-in User and stored JWT after a page reload', async () => {
    const services = createFakeServices();
    // Simulate a completed prior session: both persistence keys were set at
    // sign-in time and survive the reload.
    seedAuth();
    window.localStorage.setItem('domegym.token', 'token-1');
    const firstRender = renderApp(services);

    // The restored session drives the profile listing on mount.
    await waitFor(() => expect(asMock(services.user.listProfiles)).toHaveBeenCalled());
    expect((await screen.findAllByText(/Signed in as Test User/)).length).toBeGreaterThan(0);

    // Simulate a reload: unmount everything; localStorage survives, so a
    // fresh app instance must resume from it.
    firstRender.unmount();

    const secondServices = createFakeServices();
    renderApp(secondServices);
    expect((await screen.findAllByText(/Signed in as Test User/)).length).toBeGreaterThan(0);
    // The stored session is intact and still usable for authenticated calls.
    expect(window.localStorage.getItem('domegym.token')).toBe('token-1');
    expect(window.localStorage.getItem('domegym.auth')).toBeTruthy();
  });

  it('logs out and clears the stored JWT', async () => {
    const services = createFakeServices();
    const firstRender = renderApp(services);

    expect((await screen.findAllByText(/Signed in as Test User/)).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

    // The signed-in chrome is gone from the header.
    await waitFor(() =>
      expect(screen.queryAllByText(/Signed in as Test User/)).toHaveLength(0),
    );
    // The stored JWT and auth are cleared, so a fresh app has to sign in again.
    expect(window.localStorage.getItem('domegym.token')).toBeNull();
    expect(window.localStorage.getItem('domegym.auth')).toBeNull();
    firstRender.unmount();
    const secondRender = renderApp(createFakeServices());
    expect(
      await secondRender.findByRole('button', { name: 'Register' }),
    ).toBeInTheDocument();
  });
});
