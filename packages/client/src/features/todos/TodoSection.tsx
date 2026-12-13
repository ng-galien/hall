import type { AgendaTodo, SirenEntity } from "@hall/api-contract";
import { useState } from "react";
import { AddIcon, CheckIcon, CouncilBusinessIcon, CouncilIcon, MemberIcon } from "../../components/icons";
import { Button } from "../../components/ui/button";
import { CollapsibleSection } from "../../components/ui/collapsible-section";
import { type CalendarDay, calendarDay } from "../../components/ui/date-picker";
import { ListRow, type ListRowFact, type ListRowStatus, ListRows } from "../../components/ui/list-row";
import { useI18n } from "../../i18n/I18nProvider";
import { markdownExcerpt } from "../../lib/markdownExcerpt";
import { todoCapabilities } from "../../stores/todosStore";
import { formatShortTodoDate, splitTodosByCompletionDay, todoDueState, todoStatusTone } from "./todoStatus";
import "./todos.css";

export function useTodoStatusPill() {
  const { t, locale } = useI18n();
  const today = calendarDay(new Date());
  return (todo: AgendaTodo): ListRowStatus => {
    const state = todoDueState(todo, today);
    const tone = todoStatusTone(state);
    if (state === "completed") return { tone, label: t("todos.statusCompleted"), testId: `todo-status-${todo.id}` };
    if (state === "overdue") return { tone, label: t("todos.statusOverdue"), testId: `todo-status-${todo.id}` };
    if (state === "today") return { tone, label: t("todos.statusToday"), testId: `todo-status-${todo.id}` };
    if (state === "undated") return { tone, label: t("todos.statusUndated"), testId: `todo-status-${todo.id}` };
    return {
      tone,
      label: formatShortTodoDate(todo.dueDate as CalendarDay, locale),
      testId: `todo-status-${todo.id}`,
    };
  };
}

export function TodoListRows({
  todos,
  representations,
  onSelect,
  onToggle,
  hideBusiness = false,
  hideMeeting = false,
  testIdPrefix = "todo",
}: {
  todos: readonly AgendaTodo[];
  representations: Readonly<Record<string, SirenEntity>>;
  onSelect(todoId: string): void;
  onToggle(todo: AgendaTodo): void | Promise<void>;
  hideBusiness?: boolean;
  hideMeeting?: boolean;
  testIdPrefix?: string;
}) {
  const { t } = useI18n();
  const statusPill = useTodoStatusPill();
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const toggleRow = async (todo: AgendaTodo) => {
    if (pendingIds.has(todo.id)) return;
    setPendingIds((current) => new Set(current).add(todo.id));
    try {
      await onToggle(todo);
    } finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(todo.id);
        return next;
      });
    }
  };
  return (
    <ListRows>
      {todos.map((todo) => {
        const capabilities = todoCapabilities(representations[todo.id]);
        const canToggle = todo.status === "open" ? capabilities.complete : capabilities.reopen;
        const pending = pendingIds.has(todo.id);
        const facts: ListRowFact[] = [];
        if (todo.assignee)
          facts.push({
            key: "assignee",
            icon: <MemberIcon />,
            label: todo.assignee.name,
            testId: `${testIdPrefix}-assignee-${todo.id}`,
          });
        if (!hideBusiness && todo.councilBusiness)
          facts.push({
            key: "business",
            icon: <CouncilBusinessIcon />,
            label: todo.councilBusiness.title,
            testId: `${testIdPrefix}-business-${todo.id}`,
          });
        if (!hideMeeting && todo.councilMeeting)
          facts.push({
            key: "meeting",
            icon: <CouncilIcon />,
            label: t("calendar.meetingLabel", { number: String(todo.councilMeeting.number) }),
            testId: `${testIdPrefix}-meeting-${todo.id}`,
          });
        const notes = markdownExcerpt(todo.notesMarkdown);
        return (
          <ListRow
            key={todo.id}
            className={todo.status === "completed" ? "todo-row-completed" : undefined}
            data-testid={`${testIdPrefix}-row-${todo.id}`}
            openTestId={`${testIdPrefix}-open-${todo.id}`}
            onOpen={() => onSelect(todo.id)}
            head={
              <span className="todo-check-glyph" data-checked={todo.status === "completed" ? "true" : undefined}>
                <CheckIcon aria-hidden="true" />
              </span>
            }
            headButton={{
              "data-testid": `${testIdPrefix}-check-${todo.id}`,
              "aria-label": t(todo.status === "open" ? "todos.checkLabel" : "todos.uncheckLabel", {
                title: todo.title,
              }),
              "aria-pressed": todo.status === "completed",
              disabled: !canToggle || pending,
              onClick: () => void toggleRow(todo),
            }}
            title={todo.title}
            facts={facts}
            lines={
              notes
                ? [
                    <span key="notes" data-testid={`${testIdPrefix}-notes-${todo.id}`}>
                      {notes}
                    </span>,
                  ]
                : undefined
            }
            status={statusPill(todo)}
          />
        );
      })}
    </ListRows>
  );
}

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-280
export function TodoSection({
  title,
  testId,
  todos,
  representations,
  canCreate,
  onCreate,
  onSelect,
  onToggle,
  defaultOpen = true,
  hideBusiness = false,
  hideMeeting = false,
  className,
}: {
  title: string;
  testId: string;
  todos: readonly AgendaTodo[];
  representations: Readonly<Record<string, SirenEntity>>;
  canCreate: boolean;
  onCreate?(): void;
  onSelect(todoId: string): void;
  onToggle(todo: AgendaTodo): void | Promise<void>;
  defaultOpen?: boolean;
  hideBusiness?: boolean;
  hideMeeting?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const [showCompleted, setShowCompleted] = useState(false);

  const openCount = todos.filter((todo) => todo.status === "open").length;
  const { current: listedTodos, earlier: completedTodos } = splitTodosByCompletionDay(todos);

  return (
    <CollapsibleSection
      className={className ? `todo-section ${className}` : "todo-section"}
      testId={testId}
      title={title}
      count={openCount}
      open={open}
      onOpenChange={setOpen}
      actions={
        canCreate && onCreate ? (
          <Button type="button" variant="secondary" data-testid={`${testId}-add`} onClick={onCreate}>
            <AddIcon aria-hidden="true" />
            {t("todos.createAction")}
          </Button>
        ) : undefined
      }
    >
      {listedTodos.length > 0 ? (
        <TodoListRows
          todos={listedTodos}
          representations={representations}
          onSelect={onSelect}
          onToggle={onToggle}
          hideBusiness={hideBusiness}
          hideMeeting={hideMeeting}
          testIdPrefix={testId}
        />
      ) : (
        <p className="todo-section-empty" data-testid={`${testId}-empty`}>
          {t("todos.empty")}
        </p>
      )}
      {completedTodos.length > 0 ? (
        <div className="todo-completed-group">
          <Button
            type="button"
            variant="plain"
            className="todo-completed-toggle"
            aria-expanded={showCompleted}
            aria-pressed={showCompleted}
            data-testid={`${testId}-completed-toggle`}
            onClick={() => setShowCompleted((value) => !value)}
          >
            {t(showCompleted ? "todos.completedToggleHide" : "todos.completedToggleShow", {
              count: String(completedTodos.length),
            })}
          </Button>
          {showCompleted ? (
            <TodoListRows
              todos={completedTodos}
              representations={representations}
              onSelect={onSelect}
              onToggle={onToggle}
              hideBusiness={hideBusiness}
              hideMeeting={hideMeeting}
              testIdPrefix={testId}
            />
          ) : null}
        </div>
      ) : null}
    </CollapsibleSection>
  );
}
