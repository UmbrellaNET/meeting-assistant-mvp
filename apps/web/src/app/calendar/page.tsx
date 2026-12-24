'use client';
import Link from 'next/link';
import { useState } from 'react';
import { MeetingsCalendar } from '@/components/MeetingsCalendar';
import type { Meeting } from '@/lib/types';
import styles from './calendar.module.css';

const providers = [
  { name: 'Google Calendar', detail: 'Sync meetings from Google', mark: 'G' },
  { name: 'Outlook', detail: 'Sync meetings from Microsoft 365', mark: 'O' },
];

function dayParts(iso: string) {
  const date = new Date(iso);
  return {
    weekday: date.toLocaleDateString(undefined, { weekday: 'short' }),
    day: String(date.getDate()),
    time: date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
  };
}

export default function CalendarPage() {
  const [notice, setNotice] = useState('');
  const [meetings, setMeetings] = useState<Meeting[]>([]);

  const now = Date.now();
  const next = meetings
    .filter((meeting) => meeting.scheduled_start_at && new Date(meeting.scheduled_start_at).getTime() >= now)
    .sort((a, b) => (a.scheduled_start_at ?? '').localeCompare(b.scheduled_start_at ?? ''))
    .slice(0, 5);

  return (
    <div>
      <header className={styles.header}>
        <div>
          <h1>Calendar</h1>
          <p>Every meeting in one place. Select one to open its notes.</p>
        </div>
        <Link className="primary-button" href="/meetings/new">New meeting</Link>
      </header>
      <div className={styles.layout}>
        <MeetingsCalendar onLoad={setMeetings} />
        <aside className={styles.rail}>
          <section className={styles.card}>
            <h2>Up next</h2>
            {next.length ? (
              <ul className={styles.list}>
                {next.map((meeting) => {
                  const when = dayParts(meeting.scheduled_start_at as string);
                  return (
                    <li key={meeting.id}>
                      <time className={styles.tile} dateTime={meeting.scheduled_start_at}>
                        <span>{when.weekday}</span>
                        <strong>{when.day}</strong>
                      </time>
                      <div className={styles.main}>
                        <Link href={`/meetings/${meeting.id}`}>{meeting.title}</Link>
                        <span>{when.time}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.empty}>No upcoming meetings scheduled.</p>
            )}
          </section>
          <section className={styles.card}>
            <h2>Calendar integrations</h2>
            <p className={styles.sub}>Connect an external calendar when OAuth is available.</p>
            <ul className={styles.list}>
              {providers.map((provider) => (
                <li key={provider.name}>
                  <span className={styles.mark} aria-hidden="true">{provider.mark}</span>
                  <div className={styles.main}>
                    <strong>{provider.name}</strong>
                    <span>{provider.detail}</span>
                  </div>
                  <button className="secondary-button" type="button" onClick={() => setNotice(`${provider.name} OAuth is not configured yet.`)}>
                    Connect
                  </button>
                </li>
              ))}
            </ul>
            {notice ? <p className={styles.note} role="status">{notice}</p> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
