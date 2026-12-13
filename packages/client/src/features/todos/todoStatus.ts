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

/** Order of a list of tasks whatever their state: due date first, undated last, then creation. */
export function compareTodosInList(
  left: Pick<AgendaTodo, "id" | "dueDate" | "createdAt">,
  right: Pick<AgendaTodo, "id" | "dueDate" | "createdAt">,
): number {
  if (left.dueDate !== right.dueDate) {
    if (left.dueDate === null) return 1;
    if (right.dueDate === null) return -1;
    return left.dueDate.localeCompare(right.dueDate);
  }
  return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
}

/**
 * The tasks of a list split in two: the open ones and those completed on the current day, in place in the list, and
 * those completed on an earlier day, kept in their own group.
 */
export function splitTodosByCompletionDay<
  T extends Pick<AgendaTodo, "id" | "status" | "dueDate" | "createdAt" | "completedAt">,
>(todos: readonly T[], today: CalendarDay = calendarDay(new Date())): { current: T[]; earlier: T[] } {
  const current: T[] = [];
  const earlier: T[] = [];
  for (const todo of todos) {
    const completedToday = todo.completedAt !== null && calendarDay(new Date(todo.completedAt)) === today;
    if (todo.status === "open" || completedToday) current.push(todo);
    else earlier.push(todo);
  }
  return { current: current.sort(compareTodosInList), earlier };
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
