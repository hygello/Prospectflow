alter policy "Users can read own discovered leads"
on public.discovered_leads
to authenticated
using ((select auth.uid()) = user_id);

alter policy "Users can update own discovered leads"
on public.discovered_leads
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

alter policy "Users manage own ICP profile"
on public.icp_profiles
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

alter policy "Users insert own ICP scores"
on public.icp_scores
to authenticated
with check ((select auth.uid()) = user_id);

alter policy "Users read own ICP scores"
on public.icp_scores
to authenticated
using ((select auth.uid()) = user_id);

alter policy "Users update own ICP scores"
on public.icp_scores
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

alter policy "Users can read own lead searches"
on public.lead_searches
to authenticated
using ((select auth.uid()) = user_id);
