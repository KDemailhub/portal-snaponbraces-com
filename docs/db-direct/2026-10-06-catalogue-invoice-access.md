# Applied directly (Oct 6 2026)
Functions: is_client_org_member, can_manage_catalogue, approve_shop_item_request, effective_module_access.
Policies replaced: products/product_categories/product_variants manage, shop_links read/create/revoke,
shop_item_requests manager read (now can_manage_catalogue), invoices insert/update (+ has_permission invoicing create/edit),
receipts inserts (+ invoicing edit). Columns: shop_item_requests.archived_at, archived_by. Bucket: shop-request-images (private).
Re-apply these if the database is rebuilt from migrations.
