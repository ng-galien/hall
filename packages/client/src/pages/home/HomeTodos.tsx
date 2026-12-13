import type { AgendaTodo } from "@hall/api-contract";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AddIcon, ChevronRightIcon } from "../../components/icons";
import { RequestErrorBanner } from "../../components/Ui";
import { Button } from "../../components/ui/button";
import { LoadingIndicator } from "../../components/ui/loading-indicator";
import { SectionHeader } from "../../components/ui/section-header";
import { TodoCreateSheet } from "../../features/todos/TodoCreateSheet";
import { TodoListRows } from "../../features/todos/TodoSection";
import { TodoSheet } from "../../features/todos/TodoSheet";
import { splitTodosByCompletionDay } from "../../features/todos/todoStatus";
import { useWorkspaceReread } from "../../hooks/useWorkspaceLiveUpdates";
import { useI18n } from "../../i18n/I18nProvider";
import { useTodosStore } from "../../stores/todosStore";

const visibleRows = 5;

// @implements-requirement HALL-FR-CAL-250
// @implements-requirement HALL-FR-CAL-280
export function HomeTodos() {
  const { t } = useI18n();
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
    void load();
  }, [load]);

  useWorkspaceReread(reload);

  const openCount = todos.filter((todo) => todo.status === "open").length;
  const listedTodos = splitTodosByCompletionDay(todos).current;

  const handleToggle = async (todo: AgendaTodo) => {
    if (todo.status === "open") await complete(todo.id);
    else await reopen(todo.id);
  };

  return (
    <section className="home-block" data-testid="home-todos">
      <SectionHeader
        title={t("todos.homeTitle")}
        count={loaded ? openCount : undefined}
        countTestId="home-todos-count"
        commands={
          canCreate ? (
            <Button type="button" variant="secondary" data-testid="home-todos-add" onClick={() => setCreating(true)}>
              <AddIcon aria-hidden="true" />
              {t("todos.createAction")}
            </Button>
          ) : undefined
        }
      />
      <RequestErrorBanner error={error} onDismiss={clearError} />
      {listedTodos.length > 0 ? (
        <>
          <TodoListRows
            todos={listedTodos.slice(0, visibleRows)}
            representations={representations}
            onSelect={setSelectedTodoId}
            onToggle={handleToggle}
            testIdPrefix="home-todo"
          />
          <Link className="home-see-all" data-testid="home-todos-all" to="/calendar?view=programme">
            {t("todos.homeSeeAll")}
            <ChevronRightIcon aria-hidden="true" />
          </Link>
        </>
      ) : error ? null : loaded ? (
        <p className="home-block-empty" data-testid="home-todos-empty">
          {t("todos.homeEmpty")}
        </p>
      ) : (
        <LoadingIndicator size="zone" label={t("common.loading")} />
      )}
      <TodoCreateSheet open={creating} onClose={() => setCreating(false)} />
      <TodoSheet todoId={selectedTodoId} onClose={() => setSelectedTodoId(null)} />
    </section>
  );
}
