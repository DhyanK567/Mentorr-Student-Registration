import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { ApiError } from '../api/httpClient';
import * as mentorsApi from '../api/mentors';
import * as leetcodeApi from '../api/leetcode';
import * as menteesApi from '../api/mentees';
import { ErrorState, type ErrorStateVariant } from '../components/ui/ErrorState';
import { MentorProvider } from '../context/MentorContext';
import { RegistrationProvider } from '../context/RegistrationContext';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RegisterFormPage } from '../pages/RegisterFormPage';
import { RegisterLandingPage } from '../pages/RegisterLandingPage';
import { StartPage } from '../pages/StartPage';
import { SuccessPage } from '../pages/SuccessPage';

function renderFlow(initialEntry = '/register?mentor=T001') {
  return render(
    <MentorProvider>
      <RegistrationProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/register" element={<RegisterLandingPage />} />
            <Route path="/register/form" element={<RegisterFormPage />} />
            <Route path="/success" element={<SuccessPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </MemoryRouter>
      </RegistrationProvider>
    </MentorProvider>,
  );
}

describe('Automated accessibility audit (vitest-axe) across all pages and states', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:http://localhost/mock-photo');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/mock-photo');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  it('StartPage has 0 axe violations', async () => {
    const startView = render(
      <MemoryRouter>
        <StartPage />
      </MemoryRouter>,
    );
    expect((await axe(startView.container)).violations).toEqual([]);
  });

  it('RegisterLandingPage (invalid & valid states) has 0 axe violations', async () => {
    const invalidView = renderFlow('/register');
    expect((await axe(invalidView.container)).violations).toEqual([]);
    invalidView.unmount();

    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
    const validView = renderFlow('/register?mentor=T001');
    await screen.findByText("You're registering under");
    expect((await axe(validView.container)).violations).toEqual([]);
  });

  it('NotFoundPage has 0 axe violations', async () => {
    const { container } = renderFlow('/unknown-page');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('All 6 ErrorState variants have 0 axe violations', async () => {
    const variants: ErrorStateVariant[] = [
      'invalidQr',
      'mentorNotFound',
      'duplicateUsn',
      'serverError',
      'offline',
      'generic',
    ];
    for (const variant of variants) {
      const { container, unmount } = render(
        <main>
          <ErrorState variant={variant} onAction={() => {}} />
        </main>,
      );
      expect((await axe(container)).violations).toEqual([]);
      unmount();
    }
  });

  it('Steps 1 (empty & errors), 2, 3 (idle, not found, verified), 4 (clean & error), and Success have 0 axe violations', async () => {
    vi.spyOn(mentorsApi, 'getMentor').mockResolvedValue({
      id: 'T001',
      name: 'Dr. Meera Sharma',
      department: 'Computer Science & Engineering',
    });
    vi.spyOn(leetcodeApi, 'verifyLeetCode')
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 404))
      .mockResolvedValueOnce({
        username: 'ananya_rao',
        total: 42,
        easy: 25,
        medium: 14,
        hard: 3,
        lastSynced: '2026-12-10T00:00:00.000Z',
      });
    vi.spyOn(menteesApi, 'registerMentee')
      .mockRejectedValueOnce(new ApiError('SERVER_ERROR', 500))
      .mockResolvedValueOnce({
        menteeId: 'MNT-123456',
        reference: 'CMP-2026-123456',
        createdAt: '2026-12-10T00:00:00.000Z',
      });

    const user = userEvent.setup();
    const { container } = renderFlow('/register?mentor=T001');

    // Enter Step 1 (empty)
    await user.click(await screen.findByRole('button', { name: 'Confirm & Continue' }));
    await screen.findByRole('heading', { name: 'Personal details' });
    expect((await axe(container)).violations).toEqual([]);

    // Step 1 (with errors)
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Full name is required.');
    expect((await axe(container)).violations).toEqual([]);

    // Fill Step 1 -> Step 2
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const validPng = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'avatar.png',
      { type: 'image/png' },
    );
    fireEvent.change(input, { target: { files: [validPng] } });
    await user.type(screen.getByLabelText('Full Name'), 'Ananya Rao');
    await user.type(screen.getByLabelText('USN'), '1JS24IS043');
    await user.type(screen.getByLabelText('Email'), '1js24is043@jssateb.ac.in');
    await user.type(screen.getByLabelText('Mobile'), '9876543210');
    await user.type(screen.getByLabelText('Residential Address'), '24 Lake Road, Bengaluru');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 2
    await screen.findByRole('heading', { name: 'Academic details' });
    expect((await axe(container)).violations).toEqual([]);

    await user.selectOptions(screen.getByLabelText('Department'), 'Computer Science & Engineering');
    await user.click(screen.getByRole('radio', { name: '3' }));
    await user.click(screen.getByRole('radio', { name: 'Sem 5' }));
    await user.type(screen.getByLabelText('Number of Backlogs'), '0');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 3 (idle)
    await screen.findByRole('heading', { name: 'LeetCode profile' });
    expect((await axe(container)).violations).toEqual([]);

    // Step 3 (not found)
    await user.type(screen.getByLabelText('LeetCode profile'), 'notfound');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await screen.findByText(/PROFILE NOT FOUND\./);
    expect((await axe(container)).violations).toEqual([]);

    // Step 3 (verified)
    await user.clear(screen.getByLabelText('LeetCode profile'));
    await user.type(screen.getByLabelText('LeetCode profile'), 'ananya_rao');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await screen.findByText('VERIFIED — Public profile found.');
    expect((await axe(container)).violations).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Next' }));

    // Step 4 (without error banner)
    await screen.findByRole('heading', { name: 'Review your registration' });
    expect((await axe(container)).violations).toEqual([]);

    // Step 4 (with error banner)
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Submit registration' }));
    await screen.findByText('Something went wrong on our side. Please try again.');
    expect((await axe(container)).violations).toEqual([]);

    // Success page
    await user.click(screen.getByRole('button', { name: 'Submit registration' }));
    await screen.findByText("You're registered!");
    expect((await axe(container)).violations).toEqual([]);
  }, 15000);
});
