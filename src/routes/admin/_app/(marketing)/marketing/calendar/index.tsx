import { createFileRoute, redirect } from "@tanstack/react-router";
import { AppRoute } from "@/lib/shared/routes";

export const Route = createFileRoute("/admin/_app/(marketing)/marketing/calendar/")({
  beforeLoad: () => {
    throw redirect({ to: AppRoute.Brands });
  },
});
