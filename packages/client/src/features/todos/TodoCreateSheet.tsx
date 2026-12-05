import { useEffect, useState } from "react";
import { RequestErrorBanner } from "../../components/Ui";
import { Button } from "../../components/ui/button";
import { Sheet } from "../../components/ui/sheet";
import { useI18n } from "../../i18n/I18nProvider";
import type { ApiErrorCode } from "../../services/apiClient";
import { usePhoneLayout } from "../../shell/usePhoneLayout";
import { useTodosStore } from "../../stores/todosStore";
import { type TodoDraft, TodoFields } from "./TodoFields";
import "./todos.css";

function initialDraft(defaults?: Partial<TodoDraft>): TodoDraft {
  return {
    title: "",
    dueDate: defaults?.dueDate ?? null,
    assigneeContactId: defaults?.assigneeContactId ?? null,
    councilBusinessId: defaults?.councilBusinessId ?? null,
    councilMeetingId: defaults?.councilMeetingId ?? null,
    notesMarkdown: "",
  };
}

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-280
export function TodoCreateSheet({
  open,
  defaults,
  onClose,
  onSwitchToEvent,
}: {
  open: boolean;
  defaults?: Partial<TodoDraft>;
  onClose(): void;
  onSwitchToEvent?(): void;
}) {
  const { t } = useI18n();
  const phone = usePhoneLayout();
  const createTodo = useTodosStore((state) => state.create);
  const [draft, setDraft] = useState<TodoDraft>(() => initialDraft(defaults));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiErrorCode | null>(null);

  const defaultDueDate = defaults?.dueDate ?? null;
  const defaultAssigneeContactId = defaults?.assigneeContactId ?? null;
  const defaultCouncilBusinessId = defaults?.councilBusinessId ?? null;
  const defaultCouncilMeetingId = defaults?.councilMeetingId ?? null;

  useEffect(() => {
    if (open) {
      setDraft(
        initialDraft({
          dueDate: defaultDueDate,
          assigneeContactId: defaultAssigneeContactId,
          councilBusinessId: defaultCouncilBusinessId,
          councilMeetingId: defaultCouncilMeetingId,
        }),
      );
      setError(null);
    }
  }, [open, defaultDueDate, defaultAssigneeContactId, defaultCouncilBusinessId, defaultCouncilMeetingId]);

  const submit = async () => {
    if (saving || !draft.title.trim()) return;
    setSaving(true);
    setError(null);
    const created = await createTodo({
      title: draft.title.trim(),
      dueDate: draft.dueDate,
      assigneeContactId: draft.assigneeContactId,
      councilBusinessId: draft.councilBusinessId,
      councilMeetingId: draft.councilMeetingId,
      notesMarkdown: draft.notesMarkdown,
    });
    setSaving(false);
    if (created) {
      onClose();
    } else {
      setError(useTodosStore.getState().error);
    }
  };

  const formId = "todo-create-form";
  return (
    <Sheet
      open={open}
      side={phone ? "bottom" : "right"}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) {
          useTodosStore.getState().clearError();
          onClose();
        }
      }}
      title={t("todos.createTitle")}
      testId="todo-create-sheet"
      footer={
        <>
          <Button variant="secondary" data-testid="todo-create-cancel" disabled={saving} onClick={onClose}>
            {t("calendar.cancel")}
          </Button>
          <Button
            type="submit"
            form={formId}
            data-testid="todo-create-submit"
            disabled={saving || !draft.title.trim()}
            pending={saving}
            pendingLabel={t("todos.createButton")}
          >
            {t("todos.createButton")}
          </Button>
        </>
      }
    >
      {onSwitchToEvent ? (
        <div className="todo-create-switch" data-testid="create-kind-switch">
          <Button
            type="button"
            variant="plain"
            aria-pressed={false}
            data-testid="create-kind-event"
            disabled={saving}
            onClick={onSwitchToEvent}
          >
            {t("calendar.createSwitchEvent")}
          </Button>
          <Button type="button" variant="secondary" aria-pressed="true" data-testid="create-kind-todo">
            {t("calendar.createSwitchTodo")}
          </Button>
        </div>
      ) : null}
      <RequestErrorBanner
        error={error}
        onDismiss={() => {
          setError(null);
          useTodosStore.getState().clearError();
        }}
      />
      {open ? (
        <form
          id={formId}
          className="modal-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <TodoFields value={draft} onChange={setDraft} readOnly={saving} />
        </form>
      ) : null}
    </Sheet>
  );
}
