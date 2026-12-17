import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";
import {
  currentSubscription,
  disableReminders,
  enableReminders,
  notificationPermission,
  PermissionDeniedError,
  pushSupport,
} from "@/lib/pwa.ts";

/** Reminder notifications on this device: whether they are on, and turning them on, off or testing. */
export function useReminders() {
  const client = useQueryClient();
  const support = pushSupport();
  const subscription = useQuery({
    queryKey: ["push", "subscription"],
    queryFn: async () => (await currentSubscription())?.endpoint ?? null,
    enabled: support === "ready",
  });
  const config = useQuery({ queryKey: ["push", "config"], queryFn: api.push });
  const refresh = () => client.invalidateQueries({ queryKey: ["push"] });

  const toggle = useMutation({
    mutationFn: async (on: boolean) => {
      if (on) await enableReminders();
      else await disableReminders();
    },
    onSettled: refresh,
  });
  const test = useMutation({
    mutationFn: async () => {
      const endpoint = subscription.data;
      if (endpoint) await api.testPush(endpoint);
    },
  });
  const setTime = useMutation({
    mutationFn: api.setReminderTime,
    onSuccess: (data) => client.setQueryData(["push", "config"], data),
  });

  return {
    support,
    permission: notificationPermission(),
    enabled: Boolean(subscription.data),
    loading: subscription.isPending && support === "ready",
    denied: toggle.error instanceof PermissionDeniedError || notificationPermission() === "denied",
    failed: toggle.isError && !(toggle.error instanceof PermissionDeniedError),
    config: config.data,
    toggle,
    test,
    setTime,
  };
}
