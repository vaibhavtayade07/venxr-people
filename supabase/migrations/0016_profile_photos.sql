-- Venxr People — profile photos (M0.3, 11 Dec 2026).
-- Public Storage bucket `avatars` at <employee_id>/<file>: shown to colleagues by link (file names are random),
-- written and deleted only by the owner. employees.photo_url keeps the storage path; set_my_photo() checks that
-- the file is the caller's own before saving it, since employees cannot update their own row (RLS: admins only).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- null removes the photo.
create function set_my_photo(p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := require_employee();
begin
  if p_path is not null and (
       p_path !~ ('^' || uid::text || '/[A-Za-z0-9._-]+$')
       or not exists (select 1 from storage.objects where bucket_id = 'avatars' and name = p_path)) then
    raise exception 'Photo not found';
  end if;
  update employees set photo_url = p_path where id = uid;
end $$;

revoke all on function set_my_photo(text) from public, anon;
grant execute on function set_my_photo(text) to authenticated;
