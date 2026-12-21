'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAuth } from '@/components/AuthProvider';
import { useToast } from '@/components/ToastProvider';
import { api, downloadFile } from '@/lib/api';
import {
  formatWhen,
  invitationMeetingId,
  invitationRole,
  invitationTitle,
  invitationWhen,
  isProcessingMeeting,
  isScheduledThisWeek,
  meetingHasNotes,
  unwrapList,
  unwrapPaginated,
} from '@/lib/lists';
import type { DashboardPayload, Invitation, Meeting, Paginated } from '@/lib/types';
import styles from './dashboard.module.css';

type WorkspaceState = {
  pending: Invitation[];
  upcoming: Meeting[];
  notes: Meeting[];
  orgTotal?: number;
  orgReady?: number;
  orgProcessing?: number;
};

async function loadWorkspace(isSuperAdmin: boolean): Promise<WorkspaceState> {
  try {
    const dashboard = await api<DashboardPayload>('/dashboard');
    const state: WorkspaceState = {
      pending: unwrapList<Invitation>(dashboard.pending_invitations).filter((item) => invitationMeetingId(item)),
      upcoming: unwrapList<Meeting>(dashboard.upcoming_meetings),
      notes: unwrapList<Meeting>(dashboard.notes_ready),
      orgTotal: dashboard.total_meetings,
      orgReady: dashboard.ready_count,
      orgProcessing: dashboard.processing_count,
    };
    if (isSuperAdmin && state.orgTotal == null) {
      try {
        const meetingsPage = unwrapPaginated<Meeting>(await api('/meetings'));
        state.orgTotal = meetingsPage.total;
        state.orgReady = meetingsPage.data.filter((meeting) => meeting.status === 'ready').length;
        state.orgProcessing = meetingsPage.data.filter(isProcessingMeeting).length;
      } catch {
        // Org strip stays empty when the meetings list is unavailable.
      }
    }
    return state;
  } catch {
    // Fall back to list endpoints if the aggregate is not ready yet.
  }

  const [invitationsResult, meetingsResult] = await Promise.allSettled([
    api<unknown>('/invitations'),
    api<Paginated<Meeting>>('/meetings'),
  ]);

  const pending =
    invitationsResult.status === 'fulfilled'
      ? unwrapList<Invitation>(invitationsResult.value).filter((item) => invitationMeetingId(item))
      : [];

  const meetingsPage =
    meetingsResult.status === 'fulfilled' ? unwrapPaginated<Meeting>(meetingsResult.value) : { data: [], total: 0 };
  const meetings = meetingsPage.data;
  const upcoming = meetings.filter((meeting) => isScheduledThisWeek(meeting.scheduled_start_at));
  const notes = meetings.filter(meetingHasNotes);

  return {
    pending,
    upcoming,
    notes,
    orgTotal: isSuperAdmin ? meetingsPage.total : undefined,
    orgReady: isSuperAdmin ? meetings.filter((meeting) => meeting.status === 'ready').length : undefined,
    orgProcessing: isSuperAdmin ? meetings.filter(isProcessingMeeting).length : undefined,
  };
}

function noteState(meeting: Meeting) {
  if (meeting.status.includes('failed') || meeting.processing_status.includes('failed')) return ['failed', 'Failed'];
  if (isProcessingMeeting(meeting)) return ['busy', 'Processing'];
  if (meeting.status === 'ready') return ['ready', 'Ready'];
  return ['idle', meeting.processing_status.replaceAll('_', ' ')];
}

function dayParts(iso?: string) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return { day: '–', weekday: 'TBC', time: 'Time to be confirmed' };
  return {
    day: String(date.getDate()),
    weekday: date.toLocaleDateString(undefined, { weekday: 'short' }),
    time: date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
  };
}

export default function Dashboard() {
  const { user, isSuperAdmin } = useAuth();
  const [query, setQuery] = useState('');
  const toast = useToast();
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [error, setError] = useState('');
  const [actingId, setActingId] = useState<string>('');
  const [deleting, setDeleting] = useState<Meeting | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError('');
    return loadWorkspace(isSuperAdmin)
      .then(setWorkspace)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load dashboard'));
  }, [isSuperAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const respond = async (meetingId: string, status: 'accepted' | 'declined') => {
    setActingId(`${meetingId}:${status}`);
    setError('');
    try {
      await api(`/meetings/${meetingId}/invitations/respond`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      toast.success(status === 'accepted' ? 'Invitation accepted.' : 'Invitation declined.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update invitation');
    } finally {
      setActingId('');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/meetings/${deleting.id}`, { method: 'DELETE' });
      toast.success('Meeting deleted.');
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete meeting');
    } finally {
      setBusy(false);
    }
  };

  const exportToCalendar = async (meeting: Meeting) => {
    try {
      await downloadFile(`/meetings/${meeting.id}/calendar.ics`, `${meeting.title}.ics`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to download calendar file');
    }
  };

  const menu = (meeting: Meeting) => (
    <details className={styles.menu}>
      <summary aria-label={`More actions for ${meeting.title}`}>⋯</summary>
      <div>
        <button type="button" onClick={() => void exportToCalendar(meeting)}>Add to calendar</button>
        <button type="button" className={styles.danger} onClick={() => setDeleting(meeting)}>Delete meeting</button>
      </div>
    </details>
  );

  const loading = workspace === null && !error;
  const pending = workspace?.pending ?? [];
  const upcoming = [...(workspace?.upcoming ?? [])].sort((a, b) =>
    (a.scheduled_start_at ?? '').localeCompare(b.scheduled_start_at ?? ''),
  );
  const notes = (workspace?.notes ?? []).filter((m) => m.title.toLowerCase().includes(query.trim().toLowerCase()));
  const firstName = user?.name?.split(' ')[0];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>{firstName ? `Welcome back, ${firstName}` : 'Dashboard'}</h1>
          <p>
            {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <Link className="primary-button" href="/meetings/new">New meeting</Link>
      </header>

      {error ? (
        <div className="error-box" role="alert">
          {error} <button type="button" className={styles.textButton} onClick={() => void load()}>Try again</button>
        </div>
      ) : null}

      {isSuperAdmin && workspace ? (
        <dl className={styles.org}>
          <div><dt>Organisation meetings</dt><dd>{workspace.orgTotal ?? '–'}</dd></div>
          <div><dt>Ready for review</dt><dd>{workspace.orgReady ?? '–'}</dd></div>
          <div><dt>Processing</dt><dd>{workspace.orgProcessing ?? '–'}</dd></div>
        </dl>
      ) : null}

      {pending.length ? (
        <section className={`${styles.card} ${styles.invites}`}>
          <h2>Waiting for your reply ({pending.length})</h2>
          <ul>
            {pending.map((invitation) => {
              const id = invitationMeetingId(invitation);
              return (
                <li key={id}>
                  <div className={styles.main}>
                    <Link href={`/meetings/${id}`}>{invitationTitle(invitation)}</Link>
                    <span>{formatWhen(invitationWhen(invitation))} · {invitationRole(invitation) === 'convenor' ? 'Convenor' : 'Attendee'}</span>
                  </div>
                  <button type="button" className={styles.accept} disabled={Boolean(actingId)} onClick={() => void respond(id, 'accepted')}>Accept</button>
                  <button type="button" className={styles.decline} disabled={Boolean(actingId)} onClick={() => void respond(id, 'declined')}>Decline</button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className={styles.columns}>
        <section className={styles.card}>
          <div className={styles.heading}>
            <h2>Meeting notes</h2>
            <input type="search" aria-label="Search meeting notes" placeholder="Search by title" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {loading ? <p className={styles.empty}>Loading your notes…</p> : null}
          {workspace && !notes.length ? (
            <p className={styles.empty}>
              {query ? 'No titles match that search.' : 'No notes yet. Create a meeting and upload its transcript to get started.'}
            </p>
          ) : null}
          <ul>
            {notes.map((meeting) => {
              const [tone, label] = noteState(meeting);
              return (
                <li key={meeting.id}>
                  <div className={styles.main}>
                    <Link href={`/meetings/${meeting.id}`}>{meeting.title}</Link>
                    <span>{formatWhen(meeting.scheduled_start_at ?? meeting.created_at)}</span>
                  </div>
                  <span className={styles.state} data-tone={tone}>{label}</span>
                  {menu(meeting)}
                </li>
              );
            })}
          </ul>
        </section>

        <section className={styles.card}>
          <div className={styles.heading}>
            <h2>This week</h2>
            <Link className={styles.textButton} href="/calendar">Open calendar</Link>
          </div>
          {loading ? <p className={styles.empty}>Loading your week…</p> : null}
          {workspace && !upcoming.length ? <p className={styles.empty}>Nothing scheduled this week.</p> : null}
          <ul>
            {upcoming.map((meeting) => {
              const when = dayParts(meeting.scheduled_start_at);
              return (
                <li key={meeting.id}>
                  <time className={styles.date} dateTime={meeting.scheduled_start_at}>
                    <span>{when.weekday}</span>
                    <strong>{when.day}</strong>
                  </time>
                  <div className={styles.main}>
                    <Link href={`/meetings/${meeting.id}`}>{meeting.title}</Link>
                    <span>{when.time}</span>
                  </div>
                  {menu(meeting)}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete Meeting"
        description={deleting ? `Delete “${deleting.title}”? This cannot be undone.` : ''}
        busy={busy}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
