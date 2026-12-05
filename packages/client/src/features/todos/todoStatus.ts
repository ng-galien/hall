import type { AgendaTodo } from "@hall/api-contract";
import { type CalendarDay, calendarDay, dayDate } from "../../components/ui/date-picker";
import type { ListRowStatusTone } from "../../components/ui/list-row";

export type TodoDueState = "completed" | "overdue" | "today" | "upcoming" | "undated";

export function todoDueState(
  todo: Pick<AgendaTodo, "status" | "dueDate">,
  today: CalendarDay = calendarDay(new Date()),
): TodoDueState {
  if (todo.status === "completed") return "completed";
  if (!todo.dueDate) return "undated";
  if (todo.dueDate < today) return "overdue";
  if (todo.dueDate === today) return "today";
  return "upcoming";
}

export function todoStatusTone(state: TodoDueState): ListRowStatusTone {
  if (state === "overdue") return "danger";
  if (state === "today") return "action";
  if (state === "completed") return "success";
  return "neutral";
}

export function addDays(base: CalendarDay, offset: number): CalendarDay {
  const date = dayDate(base);
  date.setDate(date.getDate() + offset);
  return calendarDay(date);
}

export function nextWeekday(base: CalendarDay, weekday: number): CalendarDay {
  const date = dayDate(base);
  const current = date.getDay();
  const delta = (weekday - current + 7) % 7 || 7;
  date.setDate(date.getDate() + delta);
  return calendarDay(date);
}

export function formatShortTodoDate(day: CalendarDay, locale: "fr" | "en"): string {
  const date = dayDate(day);
  const languageTag = locale === "fr" ? "fr-FR" : "en-GB";
  return new Intl.DateTimeFormat(languageTag, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}
