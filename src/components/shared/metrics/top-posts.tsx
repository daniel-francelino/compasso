import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { formatDate, formatNumber, formatPercent } from "@/lib/shared/format";
import { standingLabels, standingOf } from "@/lib/shared/metrics/comparison";
import { engagementRate } from "@/lib/shared/metrics/compute";
import type { TopPost } from "@/lib/shared/metrics/dto";
import { postFormatKey, singularFormatLabels } from "@/lib/shared/metrics/insights";
import { type PostRanking, postRankingLabels } from "@/lib/shared/metrics/ranking";
import { MetricsViewer } from "@/lib/shared/metrics/report";

type Context = {
  zone: string;
  rankBy: PostRanking;
  viewer: MetricsViewer;
};

function PostOrigin({ post, viewer }: { post: TopPost; viewer: MetricsViewer }) {
  if (post.item_title && viewer === MetricsViewer.Team && post.item_id) {
    return (
      <Link
        to="/admin/marketing/content/$itemId"
        params={{ itemId: post.item_id }}
        className="text-primary underline-offset-4 hover:underline"
      >
        Conteúdo: {post.item_title}
      </Link>
    );
  }
  if (post.item_title) return <span>Conteúdo: {post.item_title}</span>;
  const fromApp = post.from_app ?? post.content_channel_id !== null;
  return (
    <span>{fromApp ? "Publicado pelo Aura Creative" : "Publicado fora do Aura Creative"}</span>
  );
}

function PostFacts({ post, zone, viewer }: { post: TopPost } & Omit<Context, "rankBy">) {
  const rate =
    viewer === MetricsViewer.Team
      ? engagementRate(post.metrics["interactions"], post.metrics["reach"])
      : null;
  const format = postFormatKey(post);
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>
        {formatDate(post.posted_at, zone)} · {singularFormatLabels[format] ?? format}
      </span>
      {rate === null ? null : <span>Engajamento: {formatPercent(rate, 1)}</span>}
      <PostOrigin post={post} viewer={viewer} />
      {post.permalink ? (
        <a
          href={post.permalink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-primary underline-offset-4 hover:underline"
        >
          Abrir no Instagram
          <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      ) : null}
    </p>
  );
}

const Caption = ({ post }: { post: TopPost }) => post.caption_excerpt?.trim() || "Post sem legenda";

export function TopPosts({ posts, zone, rankBy, viewer }: Context & { posts: TopPost[] }) {
  const ranked = posts.filter((post) => !post.measuring && post.metrics[rankBy] !== undefined);
  const measuring = viewer === MetricsViewer.Team ? posts.filter((post) => post.measuring) : [];
  const typical = ranked[0]?.typical ?? null;
  const top = Math.max(0, ...ranked.map((post) => post.metrics[rankBy] ?? 0)) || 1;
  const metric = postRankingLabels[rankBy].toLowerCase();
  return (
    <div className="space-y-3">
      {typical === null ? null : (
        <p className="text-sm text-muted-foreground">
          Resultado típico do período ({metric}): {formatNumber(typical)}. Metade dos posts ficou
          acima e metade abaixo.
        </p>
      )}
      {ranked.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum post com 7 dias ou mais para classificar neste período.
        </p>
      ) : null}
      <ol className="space-y-3">
        {ranked.map((post, index) => {
          const value = post.metrics[rankBy] ?? 0;
          const standing = standingOf(value, typical);
          return (
            <li
              key={post.external_media_id}
              className="space-y-1.5 rounded-xl border border-border p-3"
            >
              <p className="text-sm break-words text-foreground">
                <span className="font-semibold">{index + 1}. </span>
                <Caption post={post} />
              </p>
              <p className="text-sm font-semibold text-foreground">
                {formatNumber(value)}{" "}
                <span className="font-normal text-muted-foreground">
                  {metric}
                  {standing === null ? "" : ` · ${standingLabels[standing]}`}
                </span>
              </p>
              <div className="h-2 rounded-full bg-muted" aria-hidden="true">
                <div
                  className="h-2 rounded-full bg-chart-1"
                  style={{ width: `${Math.max(4, Math.round((value / top) * 100))}%` }}
                />
              </div>
              <PostFacts post={post} zone={zone} viewer={viewer} />
            </li>
          );
        })}
      </ol>
      {measuring.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Ainda medindo</h3>
          <p className="text-xs text-muted-foreground">
            Posts com menos de 7 dias ainda estão crescendo e não entram na classificação.
          </p>
          <ul className="space-y-2">
            {measuring.map((post) => (
              <li
                key={post.external_media_id}
                className="space-y-1 rounded-xl border border-dashed border-border p-3"
              >
                <p className="text-sm break-words text-foreground">
                  <Caption post={post} />
                </p>
                <PostFacts post={post} zone={zone} viewer={viewer} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
