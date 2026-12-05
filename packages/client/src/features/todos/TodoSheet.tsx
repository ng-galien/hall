import type { AgendaTodo } from "@hall/api-contract";
import { useEffect, useRef, useState } from "react";
import { RequestErrorBanner } from "../../components/Ui";
import { Button } from "../../components/ui/button";
import { LoadingIndicator } from "../../components/ui/loading-indicator";
import { Sheet } from "../../components/ui/sheet";
import { useI18n } from "../../i18n/I18nProvider";
import type { ApiErrorCode } from "../../services/apiClient";
import { usePhoneLayout } from "../../shell/usePhoneLayout";
import { todoCapabilities, useTodosStore } from "../../stores/todosStore";
import { type TodoDraft, TodoFields } from "./TodoFields";
import "./todos.css";

function draftFromTodo(todo: AgendaTodo): TodoDraft {
  return {
    title: todo.title,
    dueDate: todo.dueDate,
    assigneeContactId: todo.assigneeContactId,
    councilBusinessId: todo.councilBusinessId,
    councilMeetingId: todo.councilMeetingId,
    notesMarkdown: todo.notesMarkdown,
  };
}

function draftsEqual(a: TodoDraft, b: TodoDraft): boolean {
  return (
    a.title.trim() === b.title.trim() &&
    a.dueDate === b.dueDate &&
    a.assigneeContactId === b.assigneeContactId &&
    a.councilBusinessId === b.councilBusinessId &&
    a.councilMeetingId === b.councilMeetingId &&
    a.notesMarkdown === b.notesMarkdown
  );
}

function draftChanged(todo: AgendaTodo, draft: TodoDraft): boolean {
  return !draftsEqual(draftFromTodo(todo), draft);
}

// @implements-requirement HALL-FR-CAL-260
// @implements-requirement HALL-FR-CAL-270
// @implements-requirement HALL-FR-CAL-280
export function TodoSheet({ todoId, onClose }: { todoId: string | null; onClose(): void }) {
  const { t, formatDateTime } = useI18n();
  const phone = usePhoneLayout();
  const todo = useTodosStore((state) => (todoId ? (state.todos.find((entry) => entry.id === todoId) ?? null) : null));
  const representation = useTodosStore((state) => (todoId ? (state.representations[todoId] ?? null) : null));
  const refreshOne = useTodosStore((state) => state.refreshOne);
  const updateTodo = useTodosStore((state) => state.update);
  const completeTodo = useTodosStore((state) => state.complete);
  const reopenTodo = useTodosStore((state) => state.reopen);
  const removeTodo = useTodosStore((state) => state.remove);

  const [draft, setDraft] = useState<TodoDraft | null>(todo ? draftFromTodo(todo) : null);
  const hydratedRef = useRef<{ id: string; version: number; baseline: TodoDraft } | null>(
    todo ? { id: todo.id, version: todo.version, baseline: draftFromTodo(todo) } : null,
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<ApiErrorCode | null>(null);

  useEffect(() => {
    if (!todoId) {
      setDraft(null);
      hydratedRef.current = null;
      setConfirmDelete(false);
      setError(null);
      return;
    }
    let active = true;
    setConfirmDelete(false);
    setError(null);
    void (async () => {
      const refreshed = await refreshOne(todoId);
      if (!refreshed && active) {
        setError(useTodosStore.getState().error);
      }
    })();
    return () => {
      active = false;
    };
  }, [todoId, refreshOne]);

  useEffect(() => {
    if (!todo) return;
    const incoming = draftFromTodo(todo);
    const current = hydratedRef.current;
    if (!current || current.id !== todo.id) {
      setDraft(incoming);
      hydratedRef.current = { id: todo.id, version: todo.version, baseline: incoming };
    } else if (current.version !== todo.version) {
      const previousBaseline = current.baseline;
      setDraft((existing) => (existing && !draftsEqual(existing, previousBaseline) ? existing : incoming));
      hydratedRef.current = { id: todo.id, version: todo.version, baseline: incoming };
    }
  }, [todo]);

  const capabilities = todoCapabilities(representation);
  const dirty = Boolean(todo && draft && draftChanged(todo, draft));

  const submit = async () => {
    if (!todo || !draft || saving || !capabilities.update || !draft.title.trim()) return;
    setSaving(true);
    setError(null);
    const updated = await updateTodo(todo.id, {
      title: draft.title.trim(),
      dueDate: draft.dueDate,
      assigneeContactId: draft.assigneeContactId,
      councilBusinessId: draft.councilBusinessId,
      councilMeetingId: draft.councilMeetingId,
      notesMarkdown: draft.notesMarkdown,
    });
    setSaving(false);
    if (updated) {
      const nextDraft = draftFromTodo(updated);
      setDraft(nextDraft);
      hydratedRef.current = { id: updated.id, version: updated.version, baseline: nextDraft };
    } else {
      setError(useTodosStore.getState().error);
    }
  };

  const toggleStatus = async () => {
    if (!todo || saving) return;
    setSaving(true);
    setError(null);
    const result = todo.status === "open" ? await completeTodo(todo.id) : await reopenTodo(todo.id);
    setSaving(false);
    if (!result) setError(useTodosStore.getState().error);
  };

  const deleteConfirmed = async () => {
    if (!todo || saving || !capabilities.delete) return;
    setSaving(true);
    setError(null);
    const deleted = await removeTodo(todo.id);
    setSaving(false);
    if (deleted) {
      setConfirmDelete(false);
      onClose();
    } else {
      setError(useTodosStore.getState().error);
    }
  };

  const formId = "todo-edit-form";
  return (
    <Sheet
      open={todoId !== null}
      side={phone ? "bottom" : "right"}
      onOpenChange={(open) => {
        if (!open && !saving) {
          useTodosStore.getState().clearError();
          onClose();
        }
      }}
      title={todo?.title || t("todos.sheetTitle")}
      testId="todo-sheet"
      closeTestId="todo-sheet-close"
      footer={
        todo ? (
          <>
            {capabilities.delete ? (
              <Button
                variant="plain"
                className="hall-sheet-foot-start todo-sheet-delete"
                data-testid="todo-delete-start"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
              >
                {t("common.delete")}
              </Button>
            ) : null}
            {(todo.status === "open" && capabilities.complete) ||
            (todo.status === "completed" && !todo.completedAt && capabilities.reopen) ? (
              <Button
                variant="secondary"
                data-testid="todo-toggle-status"
                disabled={saving}
                onClick={() => void toggleStatus()}
              >
                {todo.status === "open" ? t("todos.markComplete") : t("todos.reopen")}
              </Button>
            ) : null}
            {capabilities.update ? (
              <Button
                type="submit"
                form={formId}
                data-testid="todo-save"
                disabled={saving || !dirty || !draft?.title.trim()}
                pending={saving}
                pendingLabel={t("todos.save")}
              >
                {t("todos.save")}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      <RequestErrorBanner
        error={error}
        onDismiss={() => {
          setError(null);
          useTodosStore.getState().clearError();
        }}
      />
      {!todo || !draft ? (
        error ? null : (
          <LoadingIndicator size="zone" label={t("common.loading")} />
        )
      ) : (
        <>
          {todo.status === "completed" && todo.completedAt ? (
            <div className="todo-completed-banner" data-testid="todo-completed-banner">
              <span>
                {t("todos.completedBanner", {
                  date: formatDateTime(todo.completedAt),
                  actor: todo.completedBy?.displayName ?? "",
                })}
              </span>
              {capabilities.reopen ? (
                <Button
                  type="button"
                  variant="secondary"
                  data-testid="todo-banner-reopen"
                  disabled={saving}
                  onClick={() => void toggleStatus()}
                >
                  {t("todos.reopen")}
                </Button>
              ) : null}
            </div>
          ) : null}
          <form
            id={formId}
            className="modal-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <TodoFields value={draft} onChange={setDraft} readOnly={saving || !capabilities.update} />
          </form>
          {confirmDelete ? (
            <div className="todo-delete-confirm-box" role="alert" data-testid="todo-delete-confirm-box">
              <p>{t("todos.deleteConfirmPrompt")}</p>
              <div className="todo-delete-confirm-actions">
                <Button
                  type="button"
                  variant="secondary"
                  data-testid="todo-delete-cancel"
                  disabled={saving}
                  onClick={() => setConfirmDelete(false)}
                >
                  {t("calendar.cancel")}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  data-testid="todo-delete-confirm"
                  disabled={saving}
                  pending={saving}
                  pendingLabel={t("todos.deleteConfirmAction")}
                  onClick={() => void deleteConfirmed()}
                >
                  {t("todos.deleteConfirmAction")}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </Sheet>
  );
}
