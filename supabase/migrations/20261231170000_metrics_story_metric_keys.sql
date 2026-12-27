begin;

alter table public.channel_metric_daily drop constraint channel_metric_daily_metric_check;
alter table public.channel_metric_daily add constraint channel_metric_daily_metric_check check (
  metric in (
    'followers_total', 'follows', 'unfollows', 'reach', 'views', 'profile_views',
    'accounts_engaged', 'interactions', 'likes', 'comments', 'saves', 'shares', 'profile_link_taps',
    'replies', 'navigation'
  )
);

commit;
