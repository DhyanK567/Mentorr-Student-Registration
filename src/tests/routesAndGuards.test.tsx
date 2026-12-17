import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from '../components/ui';
import { MentorProvider } from '../context/MentorContext';
import { RegistrationProvider } from '../context/RegistrationContext';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RegisterFormPage } from '../pages/RegisterFormPage';
import { RegisterLandingPage } from '../pages/RegisterLandingPage';
import { SuccessPage } from '../pages/SuccessPage';

function Bomb(): never {
  throw new Error('Unexpected render crash');
}

function renderWithProviders(initialEntry: string) {
  return render(
    <ErrorBoundary>
      <MentorProvider>
        <RegistrationProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/register/form" element={<RegisterFormPage />} />
              <Route path="/success" element={<SuccessPage />} />
              <Route path="/boom" element={<Bomb />} />
              <Route path="/register" element={<NotFoundPage />} />
              <Route path="/:id" element={<RegisterLandingPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </MemoryRouter>
        </RegistrationProvider>
      </MentorProvider>
    </ErrorBoundary>,
  );
}

describe('Route guards, 404, /:id, and ErrorBoundary', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('does not use / as the primary entry point and renders NotFoundPage on /', async () => {
    vi.stubEnv('DEV', false);
    vi.resetModules();
    window.history.pushState({}, '', '/');
    const { App } = await import('../App');
    render(<App />);
    expect(await screen.findByText('404 · PAGE NOT FOUND')).toBeInTheDocument();
    expect(screen.queryByText(/Developer Tools/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\/dev\/components/)).not.toBeInTheDocument();
  });

  it('opens RegisterLandingPage directly on /:id and identifies mentor using id param', async () => {
    for (const id of ['TCH001', 'TCH002', 'MENTOR123']) {
      window.history.pushState({}, '', `/${id}`);
      vi.resetModules();
      const freshMentorsApi = await import('../api/mentors');
      const getMentorSpy = vi
        .spyOn(freshMentorsApi, 'getMentor')
        .mockResolvedValue({
          id,
          name: `Mentor ${id}`,
          department: 'Computer Science & Engineering',
        });
      const { App } = await import('../App');
      const view = render(<App />);

      expect(await screen.findByText("You're registering under")).toBeInTheDocument();
      expect(screen.getByText(`Mentor ${id}`)).toBeInTheDocument();
      expect(getMentorSpy).toHaveBeenCalledWith(id);
      view.unmount();
    }
  });

  it('shows Mentor not found immediately for unsafe /:id format', () => {
    renderWithProviders('/bad$id');
    expect(screen.getByText('Mentor not found')).toBeInTheDocument();
  });

  it('renders NotFoundPage on /register', () => {
    renderWithProviders('/register');
    expect(screen.getByText('404 · PAGE NOT FOUND')).toBeInTheDocument();
  });

  it('shows Mentor not found when /register/form has no confirmed mentor', () => {
    renderWithProviders('/register/form');
    expect(screen.getByText('Mentor not found')).toBeInTheDocument();
  });

  it('redirects /success to 404 when no submission result or confirmed mentor exists', () => {
    renderWithProviders('/success');
    expect(screen.getByText('404 · PAGE NOT FOUND')).toBeInTheDocument();
  });

  it('renders the 404 page for unknown multi-segment routes', () => {
    renderWithProviders('/unknown/route');
    expect(screen.getByText('404 · PAGE NOT FOUND')).toBeInTheDocument();
    expect(screen.getByText("We couldn't find that page")).toBeInTheDocument();
  });

  it('catches render errors in ErrorBoundary without exposing stack traces', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderWithProviders('/boom');
    expect(screen.getByText('Unable to load this page')).toBeInTheDocument();
    expect(screen.queryByText('Unexpected render crash')).not.toBeInTheDocument();
    spy.mockRestore();
  });
});
