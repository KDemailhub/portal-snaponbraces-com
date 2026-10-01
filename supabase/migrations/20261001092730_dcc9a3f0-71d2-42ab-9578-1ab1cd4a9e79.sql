insert into public.role_permissions (role, permission_id, scope)
select r, p.id, 'global' from unnest(array['doctor','receptionist']) r
join public.permissions p on p.module='route' and p.action='open' and p.resource='/inventory'
where not exists (select 1 from public.role_permissions rp where rp.role=r and rp.permission_id=p.id);