import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServicesProvider } from '../services';
import { AuthProvider } from '../auth/AuthContext';
import { WizardProvider } from '../wizard/WizardContext';
import { Shell } from '../components/App';
import { createFakeServices, FakeServices } from '../test/fakes';
import { ApiError } from '../api/http';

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
    (services.user.login as ReturnType<typeof vi.fn>).mockRejectedValue(
      new ApiError(401, 'Invalid credentials'),
    );
    renderApp(services);

    await userEvent.type(screen.getByLabelText(/Email/i), 'test@example.com');
    await userEvent.type(screen.getByLabelText(/Password/i), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(await screen.findByText('Invalid credentials')).toBeInTheDocument();
    expect(services.user.login).toHaveBeenCalled();
  });
});
