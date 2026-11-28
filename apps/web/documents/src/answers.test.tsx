import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { JSX } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Answers, forgetReads, useLibraryRead, type FoundInsight } from './answers';
import { axeViolations } from './test/axe';

describe('documents that answer HR (J1, J2, J6)', () => {
  it('looks in your documents for what HR asked, and saves only what you tick', async () => {
    const onAnswer = vi.fn(() => Promise.resolve({ ok: true as const }));
    const { container } = render(
      <Answers
        documentIds={['d-passport']}
        titles={{ 'd-passport': 'Passport' }}
        onWaitingFor={() =>
          Promise.resolve([
            { key: 'national_id', label: 'National ID', asked: true },
            { key: 'birth_date', label: 'Date of birth', asked: false },
          ])
        }
        onLookFor={() =>
          Promise.resolve({
            ok: true,
            data: [
              {
                key: 'national_id',
                label: 'National ID',
                asked: true,
                value: 'X1234567',
                page: 1,
                documentId: 'd-passport',
              },
            ],
          })
        }
        onAnswer={onAnswer}
      />,
    );
    expect(await screen.findByText('HR is waiting for 1 detail from you')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Look in this document' }));
    expect(await screen.findByText('X1234567 · Passport, p. 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 to your record' }));
    expect(onAnswer).toHaveBeenCalledWith({ national_id: 'X1234567' });
    expect(await screen.findByText('Saved to your record.')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says nothing when the record waits for nothing', async () => {
    render(
      <Answers
        documentIds={['d-1']}
        onWaitingFor={() => Promise.resolve([])}
        onLookFor={vi.fn()}
        onAnswer={vi.fn()}
      />,
    );
    await Promise.resolve();
    expect(screen.queryByRole('button')).toBeNull();
  });

  describe('by itself, on the library', () => {
    beforeEach(() => {
      forgetReads();
    });
    const waiting = () =>
      Promise.resolve([
        { key: 'national_id', label: 'National ID', asked: false },
        { key: 'birth_date', label: 'Date of birth', asked: false },
        { key: 'iban', label: 'Bank account', asked: false },
      ]);
    const found = [
      {
        key: 'national_id',
        label: 'National ID',
        asked: false,
        value: 'X1234567',
        page: 1,
        documentId: 'd-passport',
      },
    ];

    const DOCUMENTS = [
      { id: 'd-passport', title: 'Passport', updatedAt: '2026-10-25' },
      { id: 'd-contract', title: 'Contract', updatedAt: '2026-10-14' },
    ];
    function Reader(props: {
      readonly onLookFor: Parameters<typeof useLibraryRead>[0]['onLookFor'];
      readonly onFound: (insight: FoundInsight) => void;
    }): JSX.Element {
      const reading = useLibraryRead({ documents: DOCUMENTS, onWaitingFor: waiting, ...props });
      return <p>{reading ? 'reading' : 'idle'}</p>;
    }

    it('reads without a press and hands over what it found and what it did not, once', async () => {
      let answer: (read: { ok: true; data: typeof found }) => void = () => undefined;
      const onLookFor = vi.fn(
        () =>
          new Promise<{ ok: true; data: typeof found }>((resolve) => {
            answer = resolve;
          }),
      );
      const onFound = vi.fn();
      const { unmount } = render(<Reader onLookFor={onLookFor} onFound={onFound} />);
      // While Kithena reads, it says so.
      expect(await screen.findByText('reading')).toBeTruthy();
      answer({ ok: true, data: found });
      await waitFor(() => {
        expect(onFound).toHaveBeenCalledTimes(1);
      });
      expect(onFound).toHaveBeenCalledWith({
        found: [{ ...found[0], title: 'Passport' }],
        missing: ['Date of birth', 'Bank account'],
        asked: 0,
      });
      expect(onLookFor).toHaveBeenCalledExactlyOnceWith(['d-passport', 'd-contract']);
      expect(await screen.findByText('idle')).toBeTruthy();

      // Left and come back to: the same documents are not read, or said, again.
      unmount();
      render(<Reader onLookFor={onLookFor} onFound={onFound} />);
      await Promise.resolve();
      await Promise.resolve();
      expect(onLookFor).toHaveBeenCalledTimes(1);
      expect(onFound).toHaveBeenCalledTimes(1);
    });

    it('says nothing when the documents say none of it', async () => {
      const onLookFor = vi.fn(() => Promise.resolve({ ok: true as const, data: [] }));
      const onFound = vi.fn();
      render(<Reader onLookFor={onLookFor} onFound={onFound} />);
      await waitFor(() => {
        expect(onLookFor).toHaveBeenCalledTimes(1);
      });
      expect(await screen.findByText('idle')).toBeTruthy();
      expect(onFound).not.toHaveBeenCalled();
    });
  });
});
