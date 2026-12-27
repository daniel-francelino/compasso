import { createFileRoute } from "@tanstack/react-router";
import { AccessesTab } from "@/components/marketing/accesses/accesses-tab";
import { Action } from "@/lib/shared/auth/actions";
import { requireAction } from "@/lib/shared/auth/guards";

export const Route = createFileRoute("/admin/_app/(marketing)/marketing/brands/$brandId/accesses")({
  beforeLoad: ({ context }) => requireAction(context, Action.Accesses.View),
  component: AccessesRoute,
});

function AccessesRoute() {
  const { brandId } = Route.useParams();
  return <AccessesTab brandId={brandId} />;
}
