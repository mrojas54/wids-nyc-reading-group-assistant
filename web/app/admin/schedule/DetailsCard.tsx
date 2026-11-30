"use client";

// The "Meeting details" card: the picked evening, warnings that block or
// colour the booking, the time and venue fields, who's free, and the
// save-draft / schedule actions.
import Link from "next/link";
import { Banner, Button, Card, CardBody, CardFooter, CardHeader, Input } from "@/components/ui";
import type { CandidateDay, Poll } from "@/lib/schedule/poll";
import { formatDateNY, formatTimeNY } from "@/lib/time";
import type { ScheduleMeeting } from "@/lib/schedule/loadPoll";
import { detailsView, inviteSentLine, type DraftState, type ScheduleResult } from "@/lib/schedule/details";

export type { DraftState };

export function DetailsCard({
  meeting,
  poll,
  selected,
  time,
  location,
  draftState,
  result,
  pending,
  onTimeChange,
  onLocationChange,
  onSaveDraft,
  onSchedule,
}: {
  meeting: ScheduleMeeting;
  poll: Poll;
  selected: CandidateDay | null;
  time: string;
  location: string;
  draftState: DraftState;
  result: ScheduleResult | null;
  pending: boolean;
  onTimeChange: (time: string) => void;
  onLocationChange: (location: string) => void;
  onSaveDraft: () => void;
  onSchedule: () => void;
}) {
  const view = detailsView({ meeting, poll, selected, time, location, draftState, result, pending });
  const { scheduled } = view;

  return (
    <Card>
      <CardHeader>
        <h2 className="heading heading-sm">Meeting details</h2>
      </CardHeader>
      <CardBody>
        <div className="details-stack">
          <div className="field-stack">
            <span className="eyebrow">Date</span>
            <span className="date-big">{view.dateLabel}</span>
            <span className="small">{view.summary}</span>
          </div>

          {view.notes.map((note) => (
            <div className="note-wheat" key={note}>
              <span className="dot dot-warning" />
              <span>{note}</span>
            </div>
          ))}

          <Input
            label="Start time"
            hint="New York time"
            value={time}
            onChange={(e) => onTimeChange(e.target.value)}
            error={view.timeError ?? undefined}
            disabled={!!scheduled}
            autoComplete="off"
          />
          <Input
            label="Location"
            value={location}
            placeholder="Venue, e.g. Think Coffee, 4th Ave & 11th St"
            onChange={(e) => onLocationChange(e.target.value)}
            disabled={!!scheduled}
            autoComplete="off"
          />

          <div className="who">
            <span className="eyebrow">Who’s free</span>
            <WhoRow dot="dot-free" label="Free" names={selected?.freeNames ?? []} empty="No one yet" />
            <WhoRow dot="dot-busy" label="Not free" names={selected?.busyNames ?? []} empty="No one" />
            <WhoRow dot="dot-warning" label="No answer" names={poll.unansweredNames} empty="Everyone answered" />
          </div>
        </div>
      </CardBody>
      <CardFooter>
        {scheduled ? (
          <Banner tone="success" title="Scheduled">
            {formatDateNY(scheduled.scheduledAt)} · {formatTimeNY(scheduled.scheduledAt)}.{" "}
            {scheduled.inviteSent ? (
              inviteSentLine(scheduled.total)
            ) : (
              <>
                Meeting saved. The calendar invite and RSVP email still need to go out — we logged
                it in the <Link href="/admin/logs">event log</Link>.
              </>
            )}
          </Banner>
        ) : (
          <>
            {view.errors.map((message) => (
              <p className="footer-error" key={message}>
                {message}
              </p>
            ))}
            <div className="footer-actions">
              <Button variant="ghost" onClick={onSaveDraft} disabled={view.saveDraftDisabled}>
                {view.saveDraftLabel}
              </Button>
              <Button
                variant="primary"
                iconRight="arrowRight"
                onClick={onSchedule}
                disabled={view.scheduleDisabled}
              >
                {view.scheduleLabel}
              </Button>
            </div>
          </>
        )}
      </CardFooter>
    </Card>
  );
}

function WhoRow({
  dot,
  label,
  names,
  empty,
}: {
  dot: string;
  label: string;
  names: string[];
  empty: string;
}) {
  return (
    <div className="who-row">
      <span className={`dot ${dot}`} />
      <span>
        <b>
          {label} ({names.length})
        </b>{" "}
        <span className="names">{names.length ? names.join(", ") : empty}</span>
      </span>
    </div>
  );
}
