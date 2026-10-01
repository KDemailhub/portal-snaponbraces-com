select public.access_parity_take('before: TEZ modules on');
update public.org_modules set enabled=true where org_id='b2f2000e-0172-4150-a9b7-d371f142fdca' and module in ('inventory','vendor','kiosk','audit');
select public.access_parity_take('after: TEZ modules on');