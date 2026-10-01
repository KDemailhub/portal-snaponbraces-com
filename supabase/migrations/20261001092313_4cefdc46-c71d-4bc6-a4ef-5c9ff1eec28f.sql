select public.access_parity_take('before: clinic doctor/reception matrix gaps');
insert into public.role_permissions (role, permission_id, scope)
select v.role, p.id, 'global'
from (values
 ('doctor','invoicing','create'),('doctor','inventory','view'),('doctor','inventory','create'),
 ('doctor','vendor','view'),('doctor','vendor','create'),('doctor','vendor','edit'),
 ('receptionist','inventory','view'),('receptionist','inventory','create'),('receptionist','inventory','edit'),
 ('receptionist','vendor','view'),('receptionist','vendor','create'),('receptionist','vendor','edit'),
 ('receptionist','assets','view'),('receptionist','assets','create'),('receptionist','assets','download')
) v(role,module,action)
join public.permissions p on p.module=v.module and p.action=v.action and p.resource is null
where not exists (select 1 from public.role_permissions rp where rp.role=v.role and rp.permission_id=p.id);
select public.access_parity_take('after: clinic doctor/reception matrix gaps');