import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Select } from '../components/ui/Select';
import { DEPARTMENT_OPTIONS } from '../config/appConfig';
import { DevComponentsPage } from '../pages/DevComponentsPage';

describe('UI polish: Select truncation, disabled chevron, and DevComponentsPage Interactive toggle', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:http://localhost/demo-photo');
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/demo-photo');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  it('Select applies truncate + pr-10 + title attribute and muted opacity-40 chevron when disabled', () => {
    const { container, rerender } = render(
      <Select
        label="Department"
        options={DEPARTMENT_OPTIONS}
        value="Computer Science & Engineering"
        onChange={() => {}}
      />,
    );

    const selectEl = screen.getByLabelText('Department') as HTMLSelectElement;
    expect(selectEl.className).toContain('truncate');
    expect(selectEl.className).toContain('pr-10');
    expect(selectEl).toHaveAttribute('title', 'Computer Science & Engineering');

    rerender(
      <Select
        label="Department"
        options={DEPARTMENT_OPTIONS}
        value=""
        disabled
        onChange={() => {}}
      />,
    );
    const chevron = container.querySelector('svg');
    expect(chevron?.getAttribute('class')).toContain('text-muted');
    expect(chevron?.getAttribute('class')).toContain('opacity-40');
  });

  it('DevComponentsPage Interactive toggle defaults off and enables local editing, photo validation, and 1.5s button loading', async () => {
    const user = userEvent.setup();
    render(<DevComponentsPage />);

    const toggle = screen.getByRole('switch', { name: 'Interactive' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    // First TextInput is readOnly when toggle is off
    const fullNameInputs = screen.getAllByLabelText('Full Name') as HTMLInputElement[];
    expect(fullNameInputs[0]).toHaveAttribute('readonly');

    // Turn Interactive on
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    const updatedInputs = screen.getAllByLabelText('Full Name') as HTMLInputElement[];
    expect(updatedInputs[0]).not.toHaveAttribute('readonly');
    await user.type(updatedInputs[0], 'Ananya');
    expect(updatedInputs[0].value).toBe('Ananya');

    // First Select can be changed
    const selects = screen.getAllByLabelText('Department') as HTMLSelectElement[];
    await user.selectOptions(selects[0], 'Data Science');
    expect(selects[0].value).toBe('Data Science');

    // First PhotoUploader rejects non-JPG/PNG
    const fileInputs = document.querySelectorAll('input[type="file"]');
    const badFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'doc.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInputs[0], { target: { files: [badFile] } });
    await screen.findByText('Only valid JPG and PNG images are allowed.');

    // Accepts valid PNG
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const validPng = new File([pngBytes], 'avatar.png', { type: 'image/png' });
    fireEvent.change(fileInputs[0], { target: { files: [validPng] } });
    await waitFor(() => {
      expect(screen.queryByText('Only valid JPG and PNG images are allowed.')).not.toBeInTheDocument();
    });

    // Clicking first Primary button shows loading for 1.5s
    vi.useFakeTimers();
    const continueButtons = screen.getAllByRole('button', { name: 'Continue' });
    fireEvent.click(continueButtons[0]);
    expect(screen.getAllByText('Please wait…').length).toBeGreaterThan(1);

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    vi.useRealTimers();
  });
});
