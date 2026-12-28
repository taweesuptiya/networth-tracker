-- Only signed-in users may call owns_workspace (row level security needs it);
-- handle_new_user only ever runs as the sign-up trigger.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.owns_workspace(uuid) from public, anon;
grant execute on function public.owns_workspace(uuid) to authenticated, service_role;
