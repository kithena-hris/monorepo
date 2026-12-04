'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useTransition, type JSX } from 'react';

import {
  attachNewNote,
  attachNoteFromDocuments,
  notesToAttach,
} from '../app/(app)/documents/actions';
import * as settings from '../app/(app)/settings/time-off/actions';
import * as actions from '../app/(app)/time-off/actions';
import type { ScreenLoad } from '../lib/people-screens';
import { useCachedRead } from '../lib/query';
import { AREAS } from '../lib/remotes';
import type { areaFrame } from '../lib/shell-data';
import { noteInAddress, withQuery, type HistoryMode } from '../lib/url-state';
import { useShellData } from './app-shell';
import { RemoteScreen, type RemoteRoute } from './remote-screen';
import { t } from '../lib/t';

/**
 * A Time Off screen's props, from what the server fetched and the actions
 * that call Time Off (TOF-060), as `people-screen.tsx` is People's.
 *
 * The one place the shell knows each Time Off screen's prop names. It adds
 * nothing to the data: the `Loadable` is the server's answer as it arrived,
 * and every callback is a server action or a navigation. A screen with no
 * case here is drawn with its frame alone.
 */
export interface TimeOffScreenProps {
  readonly route: RemoteRoute | null;
  readonly load: ScreenLoad | { readonly status: 'loading' };
  /** The screen's header from the area's places (`areaFrame`), as JSON. */
  readonly frame: ReturnType<typeof areaFrame>;
}

export function TimeOffScreen({ route, load, frame }: TimeOffScreenProps): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const live = useSearchParams();
  // The company has the Document center: a missing note can come from it.
  const documents = useShellData().remotes?.['documents'] !== undefined;
  // A page of approvals asked for again within half a minute is the one kept (`lib/query.tsx`).
  const cached = useCachedRead();
  const approvalsPage = useMemo(() => cached('approvalsPage', actions.approvalsPage), [cached]);
  const [, startTransition] = useTransition();
  const refresh = (): void => {
    startTransition(() => {
      router.refresh();
    });
  };
  /** A navigation the screen asks for: client-side, the page where it was. */
  const go = (to: string, mode: HistoryMode = 'push'): void => {
    if (mode === 'push') router.push(to, { scroll: false });
    else router.replace(to, { scroll: false });
  };
  const loadable =
    load.status === 'ready'
      ? { status: 'ready' as const, data: load.data }
      : load.status === 'error'
        ? {
            status: 'error' as const,
            message: load.message,
            // A refusal says why; asking again changes nothing, so nothing to press.
            ...(load.code === 'FORBIDDEN' || load.code === 'NOT_ENTITLED'
              ? { refused: true as const }
              : { retry: refresh }),
          }
        : { status: 'loading' as const };
  /*
   * A change to what the address asks, on top of the last one still on its
   * way: the address does not move until its page is in, so a second change
   * made meanwhile (the dates, straight after the type) would be built on the
   * old one and drop the first.
   */
  const heading = useRef<{ readonly from: string; readonly search: string } | null>(null);
  const ask = (patch: Readonly<Record<string, string | null>>, mode: HistoryMode): void => {
    const here = window.location.search;
    const base = heading.current?.from === here ? heading.current.search : here;
    const to = withQuery(window.location.pathname, base, patch);
    heading.current = { from: here, search: to.includes('?') ? to.slice(to.indexOf('?')) : '' };
    go(to, mode);
  };
  /** Another view in the address (a path, a query patch), followed client-side so the server reads it. */
  const goTo = (patch: Readonly<Record<string, string | null>>, path?: string): void => {
    startTransition(() => {
      const to = withQuery(path ?? window.location.pathname, window.location.search, patch);
      router.push(to, { scroll: false });
    });
  };

  const props = ((): Record<string, unknown> => {
    switch (route?.component) {
      case 'Overview':
        return { load: loadable, onPunch: actions.punch };
      case 'ParentalPlan':
        return {
          load: loadable,
          onPreview: actions.parentalEntitlement,
          onAnswer: actions.answerParental,
          onBlocks: actions.editParentalBlocks,
          onHandover: actions.saveParentalHandover,
          onSend: actions.sendParentalPlan,
          onBirth: actions.recordParentalBirth,
          onNavigate: go,
        };
      case 'ParentalCase':
        return {
          load: loadable,
          onApprove: actions.approveParentalPlan,
        };
      // The manager's (TOF-068 to TOF-073). Which tab, request or view is the
      // address; a month, a scope or a clash is a navigation Time Off answers,
      // and the types, holidays and day open are noted in the address only.
      case 'Approvals':
        return {
          load: loadable,
          path: pathname,
          query: Object.fromEntries(live),
          // The row open is the screen's own: noted in the address, never a page.
          onFilter: (patch: Readonly<Record<string, string | null>>) => {
            noteInAddress(patch, 'push');
          },
          onRead: actions.requestDecision,
          onApprove: actions.approveRequests,
          onDecide: actions.decideRequest,
          onSuggest: actions.suggestDates,
          onNavigate: go,
          // Coming up and Decided load as they scroll; the address opens the first page.
          onLoadMore: (after: string) =>
            approvalsPage(
              pathname.startsWith('/time-off/approvals/coming-up') ? 'coming_up' : 'decided',
              after,
            ),
        };
      case 'Adjustments':
        return {
          load: loadable,
          onAdjust: actions.adjustBalance,
          onDecide: actions.decideBalanceAdjustment,
          balanceOf: actions.availableBalance,
        };
      case 'Delegation':
        return {
          load: loadable,
          onSave: actions.setDelegation,
          onRemove: actions.removeDelegation,
        };
      case 'TeamCalendar':
        return {
          load: loadable,
          path: pathname,
          query: Object.fromEntries(live),
          onNavigate: go,
          onFilter: (patch: Readonly<Record<string, string | null>>) => {
            noteInAddress(patch, 'push');
          },
          onSubscribe: actions.subscribeCalendar,
          onLoadRange: actions.calendarRange,
          onSuggest: actions.suggestDates,
          onDecide: actions.decideRequest,
        };
      // The employee's screens (TOF-062 to TOF-067).
      case 'RequestTimeOff':
        return {
          load: loadable,
          // What is asked is noted in the address, where a reload or a link finds it;
          // Time Off answers the change alone, without the page (`requestAnswer`).
          onAsk: noteInAddress,
          onRead: actions.requestAnswer,
          onSend: actions.sendRequest,
          onNavigate: go,
        };
      case 'DescribeRequest':
        return {
          load: loadable,
          // The sentence and every choice changed are the address; Time Off reads them again.
          onAsk: ask,
          onNavigate: go,
        };
      case 'MyRequests':
      case 'RequestDetail':
        return {
          load: loadable,
          query: Object.fromEntries(live),
          onFilter: (patch: Readonly<Record<string, string | null>>) => {
            noteInAddress(patch, 'push');
          },
          onRead: actions.requestDetail,
          onShow: (show: string) => {
            goTo({ show: show === 'upcoming' ? null : show }, '/time-off/requests');
          },
          onCancel: actions.cancelRequest,
          onChange: actions.changeRequest,
          onShorten: actions.shortenRequest,
          onAnswer: actions.answerSuggestion,
          // A missing note comes from Documents when the company has it (Documents J5).
          ...(documents
            ? {
                notes: {
                  label: t('components.timeoff-screen.from_documents', 'From Documents'),
                  load: notesToAttach,
                  onAttach: attachNoteFromDocuments,
                  onUpload: attachNewNote,
                },
              }
            : {}),
        };
      case 'Balance':
        return { load: loadable };
      case 'Holidays':
        return {
          load: loadable,
          // The year the address names now: Back and Forward move it without a page.
          year: Number(pathname.split('/')[3]) || undefined,
          // Every year shown came with the page, so another year is the address told, no more.
          onYear: (year: number) => {
            window.history.pushState(null, '', `/time-off/holidays/${String(year)}`);
          },
          onSubscribe: actions.subscribeToCalendar,
        };
      // TOF-074 to TOF-077: attendance.
      case 'Timesheet':
        return { load: loadable, onCorrect: actions.correctPunch };
      case 'TeamNow':
        return {
          load: loadable,
          show: live.get('show'),
          // A filter of what is on the page: the address follows, nothing is read again.
          onShow: (show: string | null) => {
            noteInAddress({ show }, 'replace');
          },
        };
      case 'Exceptions':
      case 'ParentalCases':
        return { load: loadable };
      // TOF-108: the code expires in a minute, so the screen asks for the page again.
      case 'KioskCode':
        return { load: loadable, onRefresh: refresh, onSavePin: actions.setKioskPin };
      // What the nudge includes and whether it is open are the address.
      case 'Insights':
        return {
          load: loadable,
          onAsk: (patch: Readonly<Record<string, string | null>>) => {
            goTo(patch);
          },
          onSendNudges: actions.sendNudges,
        };
      case 'AttendanceRequests':
        return { load: loadable, onDecide: actions.decideOvertime };
      case 'PayPeriod':
        return {
          load: loadable,
          onClose: actions.closePayPeriod,
          onRemind: actions.remindPayPeriod,
        };
      // Settings (TOF-078 to TOF-083).
      case 'LeaveTypes':
        return {
          load: loadable,
          onAsk: (patch: Readonly<Record<string, string | null>>) => {
            goTo(patch);
          },
          onAdd: settings.addLeaveType,
          onNavigate: go,
          onSaveParentalCompany: settings.saveParentalCompany,
        };
      case 'LeaveType':
        return {
          load: loadable,
          onSaveDraft: settings.savePolicyDraft,
          onPublish: settings.publishPolicy,
          onShadow: settings.shadowRun,
          onStartPolicy: settings.startPolicy,
          onPolicy: (policy: string) => {
            goTo({ policy, as: null });
          },
          onPreviewAs: (as: string) => {
            goTo({ as });
          },
        };
      case 'DescribePolicy':
        return {
          load: loadable,
          // The text, every rule changed and every answer are the address; Time Off reads them again.
          onAsk: ask,
          onCreate: settings.createPolicyDraft,
          onNavigate: go,
        };
      case 'NegativeBalance':
        return { load: loadable, onSave: settings.saveNegativeBalance };
      case 'AttendanceSettings':
        return {
          load: loadable,
          onSave: settings.saveAttendanceRules,
          onSaveWeek: settings.saveDefaultSchedule,
        };
      case 'ApprovalSettings':
        return { load: loadable, onSave: settings.saveApprovals };
      case 'HolidaySettings':
        return {
          load: loadable,
          onYear: (year: number) => {
            goTo({ draft: null, source: null }, `/settings/time-off/holidays/${String(year)}`);
          },
          // The draft is the address, so Time Off reads the list again on the server.
          onDraft: (draft: { readonly layerKey: string; readonly source: string } | null) => {
            goTo(
              draft === null
                ? { draft: null, source: null }
                : { draft: draft.layerKey, source: draft.source },
            );
          },
          onAsk: (patch: Readonly<Record<string, string | null>>) => {
            goTo(patch);
          },
          onSaveCalendar: settings.saveHolidayCalendar,
          onRemoveCalendar: settings.removeHolidayCalendar,
          onAssign: settings.assignHolidayCalendars,
        };
      case 'Integrations':
        return {
          load: loadable,
          query: Object.fromEntries(live),
          onConnect: settings.connectIntegration,
          onDisconnect: settings.disconnectIntegration,
          onRegisterKiosk: settings.registerKiosk,
          onRevokeKiosk: settings.revokeKiosk,
          onChatAnswers: settings.setChatAnswers,
        };
      default:
        return {};
    }
  })();

  return (
    <RemoteScreen
      name={AREAS.timeoff.name}
      area={AREAS.timeoff.label}
      route={route}
      props={{
        ...props,
        // What the address asked for and Time Off refused, said above the page.
        frame:
          load.status === 'ready' && load.notice !== undefined
            ? { ...frame, notice: load.notice }
            : frame,
      }}
      // Served whole by the server and hydrated over, as People's screens are:
      // nothing stands in for it, so no skeleton ever comes between two pages.
      fallback={null}
    />
  );
}
