import { useState } from "react";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { CalendarIcon } from "../../components/icons";
import { EntitySelect } from "../../components/search/EntitySelect";
import { ResourceSearchField } from "../../components/search/ResourceSearchField";
import { Button } from "../../components/ui/button";
import { type CalendarDay, calendarDay, DatePicker } from "../../components/ui/date-picker";
import { Field, FieldPicker } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import { ReferenceBusinessContext } from "../../hooks/useReferenceMentionables";
import { useI18n } from "../../i18n/I18nProvider";
import { useContactsStore } from "../../stores/contactsStore";
import { useCouncilBusinessStore } from "../../stores/councilBusinessStore";
import { useCouncilMeetingsStore } from "../../stores/councilMeetingsStore";
import { useWrittenDay } from "../calendar/EventScheduleFields";
import { formatMeetingLabel } from "../council-meetings/meetingPresentation";
import { addDays, nextWeekday } from "./todoStatus";
import "./todos.css";

export interface TodoDraft {
  title: string;
  dueDate: string | null;
  assigneeContactId: string | null;
  councilBusinessId: string | null;
  councilMeetingId: string | null;
  notesMarkdown: string;
}

// @implements-requirement HALL-FR-CAL-250
export function TodoFields({
  value,
  onChange,
  readOnly = false,
}: {
  value: TodoDraft;
  onChange(next: TodoDraft): void;
  readOnly?: boolean;
}) {
  const { t, formatDate } = useI18n();
  const writtenDay = useWrittenDay();
  const contacts = useContactsStore((state) => state.contacts);
  const businesses = useCouncilBusinessStore((state) => state.businesses);
  const meetings = useCouncilMeetingsStore((state) => state.meetings);
  const [dateOpen, setDateOpen] = useState(false);

  const today = calendarDay(new Date());
  const tomorrow = addDays(today, 1);
  const friday = nextWeekday(today, 5);

  const assignee = contacts.find((contact) => contact.id === value.assigneeContactId);
  const business = businesses.find((item) => item.id === value.councilBusinessId);

  return (
    <div className="todo-fields">
      <Field label={t("todos.titleLabel")}>
        <Input
          data-testid="todo-title"
          required
          readOnly={readOnly}
          value={value.title}
          onChange={(event) => onChange({ ...value, title: event.target.value })}
        />
      </Field>

      <Field label={t("todos.dueDateLabel")}>
        <Popover open={dateOpen} onOpenChange={setDateOpen}>
          <PopoverTrigger asChild disabled={readOnly}>
            <FieldPicker
              data-testid="todo-due-date"
              data-value={value.dueDate ?? ""}
              disabled={readOnly}
              icon={<CalendarIcon className="hall-select-chevron" aria-hidden="true" />}
            >
              {value.dueDate ? writtenDay(value.dueDate as CalendarDay) : t("todos.dueDateNone")}
            </FieldPicker>
          </PopoverTrigger>
          <PopoverContent align="start" className="event-date-popover">
            <DatePicker
              value={(value.dueDate as CalendarDay | null) ?? today}
              testId="todo-due-date-picker"
              onSelect={(day) => {
                onChange({ ...value, dueDate: day });
                setDateOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </Field>

      {!readOnly ? (
        <div className="todo-date-shortcuts" data-layout-flow="true">
          <Button
            type="button"
            variant={value.dueDate === today ? "secondary" : "plain"}
            aria-pressed={value.dueDate === today}
            data-testid="todo-shortcut-today"
            onClick={() => onChange({ ...value, dueDate: today })}
          >
            {t("todos.dueDateToday")}
          </Button>
          <Button
            type="button"
            variant={value.dueDate === tomorrow ? "secondary" : "plain"}
            aria-pressed={value.dueDate === tomorrow}
            data-testid="todo-shortcut-tomorrow"
            onClick={() => onChange({ ...value, dueDate: tomorrow })}
          >
            {t("todos.dueDateTomorrow")}
          </Button>
          <Button
            type="button"
            variant={value.dueDate === friday ? "secondary" : "plain"}
            aria-pressed={value.dueDate === friday}
            data-testid="todo-shortcut-friday"
            onClick={() => onChange({ ...value, dueDate: friday })}
          >
            {t("todos.dueDateNextFriday")}
          </Button>
          <Button
            type="button"
            variant={value.dueDate === null ? "secondary" : "plain"}
            aria-pressed={value.dueDate === null}
            data-testid="todo-shortcut-none"
            onClick={() => onChange({ ...value, dueDate: null })}
          >
            {t("todos.dueDateClear")}
          </Button>
        </div>
      ) : null}

      <Field label={t("todos.assigneeLabel")}>
        <ResourceSearchField
          testId="todo-assignee"
          label={assignee ? `${assignee.firstName} ${assignee.lastName}` : t("todos.noAssignee")}
          scope={{ types: ["contact"] }}
          disabled={readOnly}
          onPick={(item) => onChange({ ...value, assigneeContactId: item.id })}
          onClear={() => onChange({ ...value, assigneeContactId: null })}
          clearLabel={t("todos.noAssignee")}
        />
      </Field>

      <Field label={t("todos.businessLabel")}>
        <ResourceSearchField
          testId="todo-council-business"
          label={business?.title ?? t("todos.noBusiness")}
          scope={{ types: ["councilBusiness"] }}
          disabled={readOnly}
          onPick={(item) => onChange({ ...value, councilBusinessId: item.id })}
          onClear={() => onChange({ ...value, councilBusinessId: null })}
          clearLabel={t("todos.noBusiness")}
        />
      </Field>

      <Field label={t("todos.meetingLabel")}>
        <EntitySelect
          type="meeting"
          name="councilMeetingId"
          value={value.councilMeetingId ?? ""}
          testId="todo-council-meeting"
          disabled={readOnly}
          onValueChange={(next) => onChange({ ...value, councilMeetingId: next || null })}
          options={[
            { value: "", label: t("todos.noMeeting") },
            ...meetings.map((meeting) => ({
              value: meeting.id,
              label: formatMeetingLabel(meeting, t("meetings.occurrenceLabel"), formatDate),
            })),
          ]}
        />
      </Field>

      <div className="todo-notes">
        <h3>{t("todos.notesLabel")}</h3>
        <ReferenceBusinessContext.Provider value={value.councilBusinessId ?? undefined}>
          <MarkdownEditor
            title={t("todos.notesLabel")}
            markdown={value.notesMarkdown}
            onChange={(notesMarkdown) => onChange({ ...value, notesMarkdown })}
            readOnly={readOnly}
            variant="compact"
          />
        </ReferenceBusinessContext.Provider>
      </div>
    </div>
  );
}
