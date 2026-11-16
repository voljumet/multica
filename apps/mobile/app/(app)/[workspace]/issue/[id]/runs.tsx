/**
 * Agent Runs screen — regular pushed Stack screen (title "Agent Runs"
 * from the native iOS nav header). Deliberately NOT a formSheet: a
 * scrollable list inside a formSheet fights the sheet's detent/gesture
 * machinery on iOS 26 (scroll jumps back, content vanishes). Two
 * sections: Active (queued/dispatched/running, created_at desc) and
 * Past (completed_at desc, status rank as tiebreaker). Empty sections
 * hide entirely.
 *
 * Both entry points (the in-card AgentActivityRow and the Stack-header
 * AgentHeaderBadge) now `router.push("/[workspace]/issue/[id]/runs")` —
 * the legacy `useRunsSheetStore` is gone since the route system is the
 * single source of truth for what's open.
 *
 * Past rows push a task-id-addressed execution-record screen. Keeping the
 * identifier in the route makes deep links and cache misses deterministic.
 */
import { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import type { AgentTask } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { RunRow } from "@/components/issue/run-row";
import {
  issueActiveTasksOptions,
  issueTasksOptions,
} from "@/data/queries/issues";
import { useWorkspaceStore } from "@/data/workspace-store";
import { useT } from "@/lib/i18n";

const PAST_STATUS_ORDER: Record<AgentTask["status"], number> = {
  failed: 0,
  cancelled: 1,
  completed: 2,
  queued: 99,
  deferred: 99,
  dispatched: 99,
  waiting_local_directory: 99,
  running: 99,
};

export default function IssueRunsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const wsId = useWorkspaceStore((s) => s.currentWorkspaceId);
  const { t } = useT("issues");
  const { data: activeTasks = [] } = useQuery(
    issueActiveTasksOptions(wsId, id),
  );
  const { data: allTasks = [] } = useQuery(issueTasksOptions(wsId, id));

  const active = useMemo(
    () =>
      [...activeTasks].sort((a, b) =>
        (b.created_at ?? "").localeCompare(a.created_at ?? ""),
      ),
    [activeTasks],
  );

  const past = useMemo(() => {
    const filtered = allTasks.filter(
      (t) =>
        t.status === "completed" ||
        t.status === "failed" ||
        t.status === "cancelled",
    );
    return filtered.sort((a, b) => {
      const timeDiff = (b.completed_at ?? "").localeCompare(a.completed_at ?? "");
      if (timeDiff !== 0) return timeDiff;
      return PAST_STATUS_ORDER[a.status] - PAST_STATUS_ORDER[b.status];
    });
  }, [allTasks]);

  const isEmpty = active.length === 0 && past.length === 0;

  return (
    <View style={{ flex: 1 }} className="bg-background">
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, paddingTop: 12 }}
        showsVerticalScrollIndicator={false}
      >
        {isEmpty ? (
          <View className="py-12 items-center">
            <Text className="text-sm text-muted-foreground text-center">
              {t("runs.empty")}
            </Text>
          </View>
        ) : (
          <View className="gap-3">
            {active.length > 0 ? (
              <Section title={t("runs.active")}>
                {active.map((task) => (
                  <RunRow key={task.id} task={task} issueId={id} />
                ))}
              </Section>
            ) : null}
            {past.length > 0 ? (
              <Section title={t("runs.past")}>
                {past.map((task) => (
                  <RunRow key={task.id} task={task} issueId={id} />
                ))}
              </Section>
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-1">
      <Text className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
        {title}
      </Text>
      <View>{children}</View>
    </View>
  );
}
