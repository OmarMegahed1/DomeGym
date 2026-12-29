import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { createFakeServices } from '../test/fakes';
import { renderApp, asMock } from '../test/testUtils';
import { ApiError } from '../api/http';

describe('authentication', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('registers a new user and stores the JWT', async () => {
    const services = createFakeServices();
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    await userEvent.type(screen.getByLabelText(/First name/i), 'Test');
    await userEvent.type(screen.getByLabelText(/Last name/i), 'User');
    await userEvent.type(screen.getByLabelText(/Email/i), 'test@example.com');
    await userEvent.type(screen.getByLabelText(/Password/i), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    // "Signed in as" appears in both the header and the sign-in step.
    expect((await screen.findAllByText(/Signed in as Test User/)).length).toBeGreaterThan(0);
    expect(services.user.register).toHaveBeenCalledWith({
      firstName: 'Test',
      lastName: 'User',
      email: 'test@example.com',
      password: 'password123',
    });
    expect(window.localStorage.getItem('domegym.token')).toBe('token-1');
  });

  it('shows the login error inline', async () => {
    const services = createFakeServices();
    asMock(services.user.login).mockRejectedValue(
      new ApiError(401, 'Invalid credentials'),
    );
    renderApp(services);

    await userEvent.type(screen.getByLabelText(/Email/i), 'test@example.com');
    await userEvent.type(screen.getByLabelText(/Password/i), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument();
    expect(services.user.login).toHaveBeenCalled();
  });

  it('shows a registration failure inline near the form', async () => {
    const services = createFakeServices();
    asMock(services.user.register).mockRejectedValue(
      new ApiError(409, 'Email is already in use'),
    );
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    await userEvent.type(screen.getByLabelText(/First name/i), 'Test');
    await userEvent.type(screen.getByLabelText(/Last name/i), 'User');
    await userEvent.type(screen.getByLabelText(/Email/i), 'test@example.com');
    await userEvent.type(screen.getByLabelText(/Password/i), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    // The failure is shown inline next to the form and the user stays
    // on the registration form.
    expect(await screen.findByText('Email is already in use')).toBeInTheDocument();
    expect(screen.queryByText(/Signed in as Test User/)).not.toBeInTheDocument();
    expect(window.localStorage.getItem('domegym.token')).toBeNull();
  });
});
