import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { asMock, seedAuth, renderBrowseStep, browseSession } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

describe('Browse Sessions view state', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 500 });
    window.localStorage.clear();
    seedAuth();
  });

  it('retains the filters and the result list when navigating away and back', async () => {
    const services = await renderBrowseStep();
    asMock(services.session.listSessions).mockResolvedValue([browseSession()]);

    await userEvent.type(screen.getByLabelText('Start date-time'), '2026-01-01T10:00');
    await userEvent.type(screen.getByLabelText('End date-time'), '2026-01-01T12:00');
    await userEvent.type(screen.getByLabelText('Categories (comma separated)'), 'Yoga');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/Yoga \(participants: 0\/10\)/)).toBeInTheDocument();

    // Move to an earlier step and back: the entered filters and the fetched
    // results survive the remount (story 45 — no re-entering the criteria).
    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByRole('heading', { name: 'Gym' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /11\. Sessions/ }));
    expect(await screen.findByRole('heading', { name: 'Browse Sessions' })).toBeInTheDocument();

    expect(screen.getByLabelText('Gym')).toHaveValue('gym-1');
    expect(screen.getByLabelText('Start date-time')).toHaveValue('2026-01-01T10:00');
    expect(screen.getByLabelText('End date-time')).toHaveValue('2026-01-01T12:00');
    expect(screen.getByLabelText('Categories (comma separated)')).toHaveValue('Yoga');
    expect(screen.getByText(/Yoga \(participants: 0\/10\)/)).toBeInTheDocument();
  });

  it('retains an inline search error when navigating away and back', async () => {
    const services = await renderBrowseStep();

    asMock(services.session.listSessions).mockRejectedValue(
      new ApiError(500, 'The session list is unavailable'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('The session list is unavailable')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /4\. Gym/ }));
    expect(await screen.findByRole('heading', { name: 'Gym' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /11\. Sessions/ }));
    expect(await screen.findByRole('heading', { name: 'Browse Sessions' })).toBeInTheDocument();

    expect(screen.getByText('The session list is unavailable')).toBeInTheDocument();
  });
});
