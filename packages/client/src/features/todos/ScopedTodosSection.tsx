import type { AgendaTodo } from "@hall/api-contract";
import { useCallback, useEffect, useState } from "react";
import { RequestErrorBanner } from "../../components/Ui";
import { useWorkspaceReread } from "../../hooks/useWorkspaceLiveUpdates";
import { useTodosStore } from "../../stores/todosStore";
import { TodoCreateSheet } from "./TodoCreateSheet";
import { TodoSection } from "./TodoSection";
import { TodoSheet } from "./TodoSheet";

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-280
export function ScopedTodosSection({
  title,
  testId,
  councilBusinessId,
  councilMeetingId,
  className,
}: {
  title: string;
  testId: string;
  councilBusinessId?: string;
  councilMeetingId?: string;
  className?: string;
}) {
  const todos = useTodosStore((state) => state.todos);
  const representations = useTodosStore((state) => state.representations);
  const canCreate = useTodosStore((state) => state.canCreate);
  const loaded = useTodosStore((state) => state.loaded);
  const error = useTodosStore((state) => state.error);
  const clearError = useTodosStore((state) => state.clearError);
  const load = useTodosStore((state) => state.load);
  const complete = useTodosStore((state) => state.complete);
  const reopen = useTodosStore((state) => state.reopen);

  const [creating, setCreating] = useState(false);
  const [selectedTodoId, setSelectedTodoId] = useState<string | null>(null);

  const reload = useCallback(() => useTodosStore.getState().load(), []);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  useWorkspaceReread(reload);

  const scoped = todos.filter((todo) => {
    if (councilBusinessId && todo.councilBusinessId !== councilBusinessId) return false;
    if (councilMeetingId && todo.councilMeetingId !== councilMeetingId) return false;
    return true;
  });

  const handleToggle = async (todo: AgendaTodo) => {
    if (todo.status === "open") await complete(todo.id);
    else await reopen(todo.id);
  };

  return (
    <>
      <RequestErrorBanner error={error} onDismiss={clearError} />
      <TodoSection
        title={title}
        testId={testId}
        className={className}
        todos={scoped}
        representations={representations}
        canCreate={canCreate}
        onCreate={() => setCreating(true)}
        onSelect={setSelectedTodoId}
        onToggle={handleToggle}
        hideBusiness={Boolean(councilBusinessId)}
        hideMeeting={Boolean(councilMeetingId)}
      />
      <TodoCreateSheet
        open={creating}
        defaults={{
          councilBusinessId: councilBusinessId ?? null,
          councilMeetingId: councilMeetingId ?? null,
        }}
        onClose={() => setCreating(false)}
      />
      <TodoSheet todoId={selectedTodoId} onClose={() => setSelectedTodoId(null)} />
    </>
  );
}
