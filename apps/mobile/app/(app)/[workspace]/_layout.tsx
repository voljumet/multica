import { useEffect, useRef } from "react";
import type { ComponentProps } from "react";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { workspaceListOptions } from "@/data/queries/workspaces";
import { useWorkspaceStore } from "@/data/workspace-store";
import { RealtimeProvider } from "@/data/realtime/realtime-provider";
import { useInboxRealtime } from "@/data/realtime/use-inbox-realtime";
import { useIssuesRealtime } from "@/data/realtime/use-issues-realtime";
import { useMyIssuesRealtime } from "@/data/realtime/use-my-issues-realtime";
import { useChatSessionsRealtime } from "@/data/realtime/use-chat-sessions-realtime";
import { useProjectsRealtime } from "@/data/realtime/use-projects-realtime";
import { usePinsRealtime } from "@/data/realtime/use-pins-realtime";
import { usePresenceRealtime } from "@/data/realtime/use-presence-realtime";
import { useWorkspacePresencePrefetch } from "@/lib/use-workspace-presence-prefetch";
import { ModalCloseButton } from "@/components/ui/modal-close-button";
import * as SecureStore from "expo-secure-store";
import { registerForPushNotifications } from "@/lib/push-notifications";
import { api } from "@/data/api";
import { useNewIssueDraftResetOnWorkspaceChange } from "@/data/stores/new-issue-draft-store";
import { useNewProjectDraftResetOnWorkspaceChange } from "@/data/stores/new-project-draft-store";
import { useChatSessionPickerResetOnWorkspaceChange } from "@/data/stores/chat-session-picker-store";
import { useT } from "@/lib/i18n";

// A screen that throws inside a workspace shows Retry and a way back to the
// inbox instead of taking down the whole app.
export { WorkspaceErrorBoundary as ErrorBoundary } from "@/components/workspace-error-boundary";

/**
 * Shared Stack.Screen options for every iOS formSheet-presented sheet route.
 *
 * Why these specific values:
 *   - `presentation: "formSheet"` instantiates iOS
 *     UISheetPresentationController — native grabber, stacked-card backdrop,
 *     drag-to-dismiss spring physics, detents.
 *   - `sheetAllowedDetents: [0.6, 0.95]` — explicit numeric detents. The
 *     ergonomic `"fitToContents"` is broken on iOS 26 + Expo 55
 *     (expo/expo#42904 padding inconsistency, expo/expo#42965 zero-size).
 *     Predictable two-snap presentation across every picker-row sheet >
 *     shrink-wrap; this is the right default for sheets that sit next to
 *     other sheets in the same chip row (issue / project AttributeRow) so
 *     the user gets the same gesture regardless of which chip they tap.
 *     Isolated sheets that have no neighbour to be consistent with (e.g.
 *     the workspace `menu` sheet) override this with `"fitToContents"`
 *     to avoid the large blank area below their content.
 *   - `sheetGrabberVisible: true` — surfaces the iOS native drag handle
 *     so users discover the gesture.
 *   - `contentStyle.height: "100%"` — safety net against the same
 *     zero-size class of bugs above; ensures the sheet body fills the
 *     allotted detent.
 *   - `headerShown: false` — base value only. EVERY sheet overrides this
 *     with `headerShown: true` + a `title` (spread pattern at each
 *     Stack.Screen below): a body-drawn title on formSheet paints under
 *     the native grabber (react-native-screens #3634 overlap class), so
 *     the iOS native nav header owns the title for every sheet.
 */
const SHEET_OPTIONS: ComponentProps<typeof Stack.Screen>["options"] = {
  presentation: "formSheet",
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.6, 0.95],
  sheetCornerRadius: 20,
  contentStyle: { height: "100%" },
  headerShown: false,
};

/**
 * Cold-start deep-link anchor. Expo Router otherwise treats whatever
 * route resolves the URL as the root of the stack — if the user opens a
 * notification that targets `issue/[id]/picker/status` directly, they
 * land on the formSheet with NO parent under it, no way to go back to
 * the tabs. `anchor: "(tabs)"` tells the router to mount the tab UI as
 * the implicit underlying screen so back/swipe-dismiss returns the user
 * to a sensible base state.
 */
export const unstable_settings = { anchor: "(tabs)" } as const;

/**
 * Mounts every per-feature realtime subscription. Lives inside
 * RealtimeProvider so the WSClient context is available, and stays alive
 * for the whole workspace session — the inbox unread count must keep
 * refreshing even while the user is on an issue page or settings, not
 * just when the inbox tab is foregrounded.
 *
 * Add new realtime feature hooks here as they land (issue, chat, etc).
 */
function RealtimeSubscriptions() {
  useInboxRealtime();
  useIssuesRealtime();
  useMyIssuesRealtime();
  useChatSessionsRealtime();
  useProjectsRealtime();
  usePinsRealtime();
  // Presence: warm the three queries up front so avatars don't flash a
  // dotless first render, and listen for daemon/agent/task events to keep
  // the runtime + snapshot caches fresh. See use-presence-realtime.ts for
  // the deliberately-skipped high-frequency events.
  useWorkspacePresencePrefetch();
  usePresenceRealtime();
  return null;
}

/**
 * Workspace context layout. Reads the slug from the URL (the route is the
 * source of truth), validates
 * membership against the workspaces list, then syncs id+slug into the
 * Zustand store so ApiClient.fetch can read the slug synchronously when
 * injecting the X-Workspace-Slug header.
 *
 * If the slug doesn't match any workspace the user belongs to, redirect to
 * /select-workspace (covers stale persisted slugs after the user lost
 * membership, deep links to wrong slugs, etc.).
 */
export default function WorkspaceLayout() {
  const { workspace: slug } = useLocalSearchParams<{ workspace: string }>();
  const { t } = useT("navigation");
  const { data: workspaces, isLoading } = useQuery(workspaceListOptions());
  const setCurrentWorkspace = useWorkspaceStore((s) => s.setCurrentWorkspace);

  const matched = workspaces?.find((w) => w.slug === slug);

  useEffect(() => {
    if (matched) {
      setCurrentWorkspace(matched.id, matched.slug);
    }
  }, [matched, setCurrentWorkspace]);

  // Register for push notifications once per workspace session.
  // Guard with a ref to prevent re-registration on re-renders.
  const pushRegisteredRef = useRef(false);

  useEffect(() => {
    if (!matched || pushRegisteredRef.current) return;
    pushRegisteredRef.current = true;

    void (async () => {
      try {
        const token = await registerForPushNotifications();
        if (!token) return;

        const stored = await SecureStore.getItemAsync("push-token");
        if (stored === token) return; // unchanged, skip re-registration

        await api.registerPushToken(token);
        await SecureStore.setItemAsync("push-token", token);
      } catch (err) {
        // Non-critical — log and continue. Push is a best-effort channel.
        console.warn("[push] registration failed", err);
      }
    })();
  }, [matched]);

  // Wipe cross-route Zustand draft stores whenever the active workspace
  // changes — a draft picked under workspace A (assignee id, draft
  // session id, etc.) is invalid in workspace B and must not leak.
  useNewIssueDraftResetOnWorkspaceChange(matched?.id ?? null);
  useNewProjectDraftResetOnWorkspaceChange(matched?.id ?? null);
  useChatSessionPickerResetOnWorkspaceChange(matched?.id ?? null);

  // Wait for the workspaces list before deciding membership — otherwise a
  // valid deep link would briefly redirect away on cold start.
  if (isLoading) return null;

  if (!matched) return <Redirect href="/select-workspace" />;

  // Tabs hide their own header; pushed screens (issue/[id]) get a native
  // iOS Stack header with the standard back button + swipe-to-dismiss.
  return (
    <RealtimeProvider>
      <RealtimeSubscriptions />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="issue/[id]"
          options={{
            title: t("navigation:routes.issue"),
            headerBackTitle: t("back"),
          }}
        />
        <Stack.Screen
          name="project/[id]"
          options={{
            title: t("navigation:routes.project"),
            headerBackTitle: t("back"),
          }}
        />
        <Stack.Screen
          name="project/[id]/edit"
          options={{
            title: t("navigation:routes.edit_project"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="issue/[id]/edit"
          options={{
            title: t("navigation:routes.edit_issue"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="project/new"
          options={{
            title: t("navigation:routes.new_project"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen name="inbox/[id]" options={SHEET_OPTIONS} />
        {/* Issue-detail formSheet pickers. All share the same sheet config:
            explicit numeric detents to dodge expo/expo#42904+#42965 (the
            `fitToContents` zero-size / padding bugs on iOS 26 + Expo 55),
            iOS native grabber, and contentStyle.height=100% as a safety
            net against the same zero-size class of bugs. */}
        <Stack.Screen
          name="issue/[id]/picker/status"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Status",
          }}
        />
        <Stack.Screen
          name="issue/[id]/picker/priority"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Priority",
          }}
        />
        {/* Standard: every formSheet sheet uses the iOS-native nav header
            (headerShown: true + title). Eliminates the #3634 overlap class
            of bugs (body-drawn title painting under the native grabber).
            Search-enabled pickers additionally wire
            `headerSearchBarOptions` via useNativeSearchBar in the route. */}
        <Stack.Screen
          name="issue/[id]/picker/assignee"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("navigation:routes.assignee"),
          }}
        />
        <Stack.Screen
          name="issue/[id]/picker/label"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Label",
          }}
        />
        <Stack.Screen
          name="mention-picker"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("navigation:routes.mention"),
          }}
        />
        <Stack.Screen
          name="issue/[id]/picker/project"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Project",
          }}
        />
        <Stack.Screen
          name="issue/[id]/picker/due-date"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Due date",
          }}
        />
        {/* Agent Runs + per-task transcript are regular pushed screens,
            NOT formSheets: a scrollable log inside a formSheet fights the
            sheet's detent/gesture machinery on iOS 26 (scroll jumps back,
            content vanishes on tap/scroll), and a formSheet stacked on a
            formSheet made it worse. Standard push + native header is
            stable; swipe-back returns issue → runs → transcript. */}
        <Stack.Screen
          name="issue/[id]/runs"
          options={{ title: "Agent Runs", headerBackTitle: "Back" }}
        />
        <Stack.Screen
          name="issue/[id]/runs/[taskId]"
          options={{ title: "Transcript", headerBackTitle: "Agent Runs" }}
        />
        <Stack.Screen
          name="issue/[id]/run/[taskId]"
          options={{
            title: t("navigation:routes.execution_record"),
            // Opened above the runs formSheet; dismiss back to that sheet.
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        {/* Full emoji picker for a comment reaction. Pushed from the "+"
            button inside the comment long-press tapback row — see
            components/issue/comment-context-menu.tsx. */}
        <Stack.Screen
          name="issue/[id]/comment/[commentId]/emoji-picker"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Add Reaction",
          }}
        />
        {/* Project-detail formSheet pickers. */}
        <Stack.Screen
          name="project/[id]/picker/status"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Status",
          }}
        />
        <Stack.Screen
          name="project/[id]/picker/priority"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Priority",
          }}
        />
        <Stack.Screen
          name="project/[id]/picker/lead"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Lead",
          }}
        />
        <Stack.Screen
          name="project/[id]/add-resource"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Attach repository",
          }}
        />
        {/* New-issue draft formSheet pickers — stacked on top of the
            new-issue.tsx Stack.Screen (which is itself a `modal`).
            Expo Router 55 / RN Screens 4 support a formSheet pushed on top
            of a modal in the same Stack. */}
        <Stack.Screen
          name="new-issue-picker/status"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Status",
          }}
        />
        <Stack.Screen
          name="new-issue-picker/priority"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Priority",
          }}
        />
        <Stack.Screen
          name="new-issue-picker/assignee"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: t("navigation:routes.assignee"),
          }}
        />
        <Stack.Screen
          name="new-issue-picker/project"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Project",
          }}
        />
        <Stack.Screen
          name="new-issue-picker/due-date"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Due date",
          }}
        />
        {/* New-project draft formSheet pickers — same pattern as
            new-issue-picker/*. Stacked on top of `project/new` (a modal). */}
        <Stack.Screen
          name="new-project-picker/status"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Status",
          }}
        />
        <Stack.Screen
          name="new-project-picker/priority"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Priority",
          }}
        />
        {/* Shared filter sheet for My Issues and the workspace Issues page —
            chooses the right view-store via `?scope=my|all` URL param. */}
        <Stack.Screen
          name="issues-filter"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Filter",
          }}
        />
        {/* Chat session-switch sheet. */}
        <Stack.Screen
          name="chat-sessions"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Chats",
          }}
        />
        {/* Workspace switcher — reached from the More popover's collapsed
            WorkspaceCard. Two-step (pick → iOS Alert confirm → switch). */}
        <Stack.Screen
          name="switch-workspace"
          options={{
            ...SHEET_OPTIONS,
            headerShown: true,
            title: "Switch workspace",
          }}
        />
        <Stack.Screen
          name="more/agents"
            options={{
              title: t("navigation:routes.agents"),
              headerBackTitle: t("back"),
            }}
        />
        <Stack.Screen
          name="more/inbox"
          options={{ title: "Inbox", headerBackTitle: "Back" }}
        />
        <Stack.Screen
          name="more/my-issues"
          options={{ title: "My Issues", headerBackTitle: "Back" }}
        />
        <Stack.Screen
          name="more/settings"
            options={{
              title: t("navigation:routes.settings"),
              headerBackTitle: t("back"),
            }}
        />
        <Stack.Screen
          name="more/settings/profile"
            options={{
              title: t("navigation:routes.profile"),
              headerBackTitle: t("navigation:routes.settings"),
            }}
        />
        <Stack.Screen
          name="more/settings/notifications"
            options={{
              title: t("navigation:routes.notifications"),
              headerBackTitle: t("navigation:routes.settings"),
            }}
        />
        <Stack.Screen
          name="new-issue"
          options={{
            title: t("navigation:routes.new_issue"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
        <Stack.Screen
          name="search"
          options={{
            title: t("navigation:routes.search"),
            presentation: "modal",
            headerLeft: () => <ModalCloseButton />,
          }}
        />
      </Stack>
    </RealtimeProvider>
  );
}
