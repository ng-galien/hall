import {
  CalendarIcon,
  CouncilBusinessIcon,
  CouncilIcon,
  LocationIcon,
  MemberIcon,
  MembersIcon,
} from "../../components/icons";
import { type CalendarDay, calendarDay, dayDate } from "../../components/ui/date-picker";
import { ListRow, type ListRowFact, ListRowIcon, type ListRowStatus, ListRows } from "../../components/ui/list-row";
import { useI18n } from "../../i18n/I18nProvider";
import { writtenTime } from "./EventScheduleFields";
import { localDateTime } from "./eventDates";

/** One occurrence shown by the calendar: an appointment or a scheduled council meeting. */
export interface CalendarOccurrence {
  id: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  location?: string;
  resourceId?: string;
  meetingReference?: string;
  /** Names of the participants the account can read, then the number of those it cannot. */
  participants?: { names: string[]; unnamed: number };
  councilBusiness?: string;
  /** Beginning of the notes, as plain text. */
  notes?: string;
  chair?: string;
  secretary?: string;
  meetingPhase?: "inProgress" | "closed";
}

function firstDay(occurrence: CalendarOccurrence): CalendarDay {
  return occurrence.allDay ? occurrence.start.slice(0, 10) : calendarDay(new Date(occurrence.start));
}

function lastDay(occurrence: CalendarOccurrence): CalendarDay {
  if (!occurrence.end) return firstDay(occurrence);
  const endDate = occurrence.allDay ? dayDate(occurrence.end.slice(0, 10)) : new Date(occurrence.end);
  if (occurrence.allDay) endDate.setDate(endDate.getDate() - 1);
  else endDate.setMilliseconds(endDate.getMilliseconds() - 1);
  const last = calendarDay(endDate);
  return last < firstDay(occurrence) ? firstDay(occurrence) : last;
}

function occurrenceDays(occurrence: CalendarOccurrence): CalendarDay[] {
  const first = firstDay(occurrence);
  const last = lastDay(occurrence);
  const days: CalendarDay[] = [];
  for (let day = dayDate(first); calendarDay(day) <= last && days.length < 62; day.setDate(day.getDate() + 1))
    days.push(calendarDay(day));
  return days.length > 0 ? days : [first];
}

/** A day title starts with a capital letter, written in the text itself. */
function initialCapital(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

// @implements-requirement HALL-FR-CAL-220
/**
 * The coming appointments and council meetings, from a day onward, grouped by day in the order of time; an
 * appointment of several days appears under each of its days.
 */
export function CalendarList({
  occurrences,
  from,
  onOpen,
}: {
  occurrences: CalendarOccurrence[];
  from: CalendarDay;
  onOpen(occurrence: CalendarOccurrence): void;
}) {
  const { t, plural, locale } = useI18n();
  const languageTag = locale === "fr" ? "fr-FR" : "en-GB";
  const today = calendarDay(new Date());
  const groups = new Map<CalendarDay, CalendarOccurrence[]>();
  for (const occurrence of occurrences)
    for (const day of occurrenceDays(occurrence))
      if (day >= from) groups.set(day, [...(groups.get(day) ?? []), occurrence]);
  const days = [...groups.keys()].sort();
  const timeOf = (value: string) => writtenTime(localDateTime(value).slice(11, 16));
  const shortDay = (day: CalendarDay) => {
    const date = dayDate(day);
    return new Intl.DateTimeFormat(languageTag, {
      day: "numeric",
      month: "short",
      ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
    }).format(date);
  };
  const scheduleOn = (occurrence: CalendarOccurrence, day: CalendarDay) => {
    const first = firstDay(occurrence);
    const last = lastDay(occurrence);
    if (occurrence.allDay)
      return first !== last && day === first
        ? `${t("calendar.allDay")} – ${t("calendar.untilDay", { date: shortDay(last) })}`
        : t("calendar.allDay");
    if (!occurrence.end) return day === first ? timeOf(occurrence.start) : t("calendar.allDay");
    if (first === last) return `${timeOf(occurrence.start)} – ${timeOf(occurrence.end)}`;
    if (day === first) return `${timeOf(occurrence.start)} – ${shortDay(last)}, ${timeOf(occurrence.end)}`;
    if (day === last) return t("calendar.until", { time: timeOf(occurrence.end) });
    return t("calendar.allDay");
  };
  const factsOf = (occurrence: CalendarOccurrence): ListRowFact[] => {
    const facts: ListRowFact[] = [];
    const testId = (name: string) => `calendar-list-${name}-${occurrence.id}`;
    if (occurrence.location)
      facts.push({ key: "location", icon: <LocationIcon />, label: occurrence.location, testId: testId("location") });
    const participants = occurrence.participants;
    if (participants && participants.names.length > 0)
      facts.push({
        key: "participants",
        icon: <MembersIcon />,
        label: [participants.names.join(", "), participants.unnamed > 0 ? `+${participants.unnamed}` : null]
          .filter(Boolean)
          .join(" "),
        testId: testId("participants"),
      });
    else if (participants && participants.unnamed > 0)
      facts.push({
        key: "participants",
        icon: <MembersIcon />,
        label: plural(participants.unnamed, "calendar.participantsCount.one", "calendar.participantsCount.other"),
        testId: testId("participants"),
      });
    if (occurrence.chair)
      facts.push({
        key: "chair",
        icon: <MemberIcon />,
        label: t("calendar.chair", { name: occurrence.chair }),
        testId: testId("chair"),
      });
    if (occurrence.secretary)
      facts.push({
        key: "secretary",
        icon: <MemberIcon />,
        label: t("calendar.secretary", { name: occurrence.secretary }),
        testId: testId("secretary"),
      });
    if (occurrence.councilBusiness)
      facts.push({
        key: "business",
        icon: <CouncilBusinessIcon />,
        label: occurrence.councilBusiness,
        testId: testId("business"),
      });
    return facts;
  };
  const statusOf = (occurrence: CalendarOccurrence): ListRowStatus | undefined =>
    occurrence.meetingPhase === "inProgress"
      ? { tone: "action", label: t("meetingStatus.inProgress") }
      : occurrence.meetingPhase === "closed"
        ? { tone: "neutral", label: t("meetingStatus.closed") }
        : undefined;
  const dayTitle = (day: CalendarDay) => {
    const date = dayDate(day);
    return new Intl.DateTimeFormat(languageTag, {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
    }).format(date);
  };
  if (days.length === 0)
    return (
      <p className="calendar-list-empty" data-testid="calendar-list-empty">
        {t("calendar.listEmpty")}
      </p>
    );
  return (
    <div className="calendar-list" data-testid="calendar-list">
      {days.map((day) => {
        const entries = [...(groups.get(day) ?? [])].sort((left, right) =>
          left.allDay === right.allDay ? left.start.localeCompare(right.start) : left.allDay ? -1 : 1,
        );
        return (
          <section key={day} className="calendar-list-day" data-testid={`calendar-list-day-${day}`}>
            <h3 className="calendar-list-day-title" data-today={day === today ? "true" : undefined}>
              {day === today ? `${t("calendar.today")}, ${dayTitle(day)}` : initialCapital(dayTitle(day))}
            </h3>
            <ListRows>
              {entries.map((occurrence) => {
                return (
                  <ListRow
                    key={`${occurrence.id}-${day}`}
                    data-testid={`calendar-list-item-${occurrence.id}`}
                    openTestId={`calendar-list-open-${occurrence.id}`}
                    onOpen={() => onOpen(occurrence)}
                    head={
                      <ListRowIcon nature="council">
                        {occurrence.meetingReference ? <CouncilIcon /> : <CalendarIcon />}
                      </ListRowIcon>
                    }
                    overline={scheduleOn(occurrence, day)}
                    title={occurrence.title}
                    facts={factsOf(occurrence)}
                    lines={
                      occurrence.notes
                        ? [
                            <span key="notes" data-testid={`calendar-list-notes-${occurrence.id}`}>
                              {occurrence.notes}
                            </span>,
                          ]
                        : undefined
                    }
                    status={statusOf(occurrence)}
                  />
                );
              })}
            </ListRows>
          </section>
        );
      })}
    </div>
  );
}
