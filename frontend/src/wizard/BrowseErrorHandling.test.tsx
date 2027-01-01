import { describe, it, expect, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeServices } from '../test/fakes';
import { asMock, seedAuth, renderApp, renderBrowseStep, browseSession } from '../test/testUtils';
import { setWaitConfig } from '../wizard/wait';
import { ApiError } from '../api/http';

// Regression coverage for issue #10 / Story 44: the Browse Sessions search is
// an API action like any other, so a rejected listSessions must surface inline
// next to the Search control instead of becoming an unhandled rejection. The
// API-client fake is the single seam (see docs/specs/frontend.md).

// The Browse Sessions step's own <section> — the region the inline error must
// live in (as opposed to the Shell's global wizard-error banner).
function browseSection(): HTMLElement {
  return screen
    .getByRole('heading', { name: 'Browse Sessions' })
    .closest('section') as HTMLElement;
}

describe('Browse Sessions inline errors', () => {
  beforeEach(() => {
    setWaitConfig({ intervalMs: 10, timeoutMs: 500 });
    window.localStorage.clear();
    seedAuth();
  });

  it('asks the User to select a Gym before searching instead of silently returning', async () => {
    const services = createFakeServices();
    asMock(services.gym.listSubscriptions).mockResolvedValue([
      { id: 'sub-1', subscriptionType: 'Pro' },
    ]);
    renderApp(services);

    await userEvent.click(screen.getByRole('button', { name: /11\. Sessions/ }));
    // Wait for the Gym options to load, but leave the placeholder selected.
    expect(await screen.findByRole('option', { name: 'Gym A' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Select a Gym first.');
    expect(services.session.listSessions).not.toHaveBeenCalled();
  });

  it('shows a rejected search error inline next to the Search control', async () => {
    const services = await renderBrowseStep();
    asMock(services.session.listSessions).mockRejectedValue(
      new ApiError(500, 'The session list is unavailable'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    // The service's error description is shown as an alert. findByRole also
    // rejects if more than one alert renders, so the global banner cannot
    // duplicate it.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The session list is unavailable');

    // The alert shares the Browse section/container with the Search action and
    // is rendered after it (not at the top of the step or in the Shell banner).
    const section = browseSection();
    const searchButton = within(section).getByRole('button', { name: 'Search' });
    expect(within(section).getByRole('alert')).toBe(alert);
    expect(alert.parentElement).toBe(searchButton.parentElement);
    expect(
      searchButton.compareDocumentPosition(alert) &
        window.Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(window.Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('clears the inline error and shows results after a successful retry', async () => {
    const services = await renderBrowseStep();
    asMock(services.session.listSessions).mockRejectedValueOnce(
      new ApiError(500, 'The session list is unavailable'),
    );
    asMock(services.session.listSessions).mockResolvedValueOnce([browseSession()]);

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The session list is unavailable',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText(/Yoga \(participants: 0\/10\)/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.queryByText('The session list is unavailable'),
    ).not.toBeInTheDocument();
  });

  it('maps a generic service error to a contextual Search fallback', async () => {
    const services = await renderBrowseStep();
    // The HTTP helper normalizes an unhelpful ProblemDetails body to the
    // generic "Request failed" message; the Browse slice replaces that with
    // its own contextual fallback.
    asMock(services.session.listSessions).mockRejectedValue(
      new ApiError(502, 'Request failed'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Search failed.');
  });

  it('falls back to a generic message when the rejection is not an Error', async () => {
    const services = await renderBrowseStep();
    asMock(services.session.listSessions).mockRejectedValue('network failure');

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Search failed.');
  });

  it('keeps the chosen Gym and filter values after a failed search so the User can retry', async () => {
    const services = await renderBrowseStep();
    await userEvent.type(
      screen.getByLabelText('Categories (comma separated)'),
      'Yoga',
    );
    asMock(services.session.listSessions).mockRejectedValueOnce(
      new ApiError(500, 'The session list is unavailable'),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    // The failure only replaces results/error; the entered criteria survive
    // and the request crossed the seam with the parsed query.
    expect(screen.getByLabelText('Gym')).toHaveValue('gym-1');
    expect(screen.getByLabelText('Categories (comma separated)')).toHaveValue('Yoga');
    expect(services.session.listSessions).toHaveBeenCalledWith('gym-1', {
      categories: ['Yoga'],
    });
  });
});
