-- Venxr People — HR publishes policies as PDFs from the app (M6.1, 11 Dec 2026).
-- Each policy may carry a PDF in the private `policies` bucket; the text in `body` stays, because Pipo answers
-- from it. A new PDF or new text makes a new version, so everyone is asked to read it again (0013).

alter table policies        add column pdf_path text;
alter table policy_versions add column pdf_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('policies', 'policies', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

-- Everyone signed in reads; HR uploads. No update or delete, so older versions keep their files.
create policy policies_pdf_select on storage.objects for select to authenticated
  using (bucket_id = 'policies' and public.my_role() is not null);
create policy policies_pdf_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'policies' and public.is_admin());

create or replace function policies_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.version := old.version;
    if new.body is distinct from old.body or new.pdf_path is distinct from old.pdf_path then
      new.version := old.version + 1;
      new.updated_at := now();
      if new.effective_date is not distinct from old.effective_date then new.effective_date := ist_today(); end if;
    end if;
  end if;
  return new;
end $$;

create or replace function policies_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into policy_versions (slug, version, title, body, effective_date, pdf_path)
  values (new.slug, new.version, new.title, new.body, new.effective_date, new.pdf_path)
  on conflict (slug, version) do update set title = excluded.title, effective_date = excluded.effective_date;
  return null;
end $$;

-- HR adds (p_slug null) or edits a policy. Returns the slug.
create function save_policy(p_slug text, p_title text, p_category text, p_effective_date date, p_body text, p_pdf_path text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  s text := p_slug;
  base text;
  n int := 1;
begin
  perform require_employee();
  if not is_admin() then raise exception 'Only HR can publish policies'; end if;
  if p_pdf_path is not null and not exists (select 1 from storage.objects where bucket_id = 'policies' and name = p_pdf_path) then
    raise exception 'PDF not found';
  end if;
  if s is null then
    base := coalesce(nullif(trim(both '-' from regexp_replace(lower(coalesce(p_title, '')), '[^a-z0-9]+', '-', 'g')), ''), 'policy');
    s := base;
    while exists (select 1 from policies where slug = s) loop
      n := n + 1;
      s := base || '-' || n;
    end loop;
    insert into policies (slug, title, category, effective_date, body, pdf_path)
    values (s, trim(p_title), p_category, coalesce(p_effective_date, ist_today()), trim(p_body), p_pdf_path);
  else
    update policies
       set title = trim(p_title), category = p_category, body = trim(p_body), pdf_path = p_pdf_path,
           effective_date = coalesce(p_effective_date, effective_date)
     where slug = s;
    if not found then raise exception 'Policy not found'; end if;
  end if;
  return s;
end $$;

revoke all on function save_policy(text, text, text, date, text, text) from public, anon;
grant execute on function save_policy(text, text, text, date, text, text) to authenticated;
