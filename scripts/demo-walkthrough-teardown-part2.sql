-- Removes exactly the rows created by scripts/demo-walkthrough-seed-part2.sql.
-- Run BEFORE scripts/demo-walkthrough-teardown.sql. Safe to run more than once.
BEGIN;

DO $$
DECLARE
  v_patient uuid;
  v_case uuid;
  v_org uuid;
  v_circle uuid;
  v_product uuid;
  v_cat uuid;
  v_take uuid;
  v_journey uuid;
  v_asset uuid;
BEGIN
  SELECT id INTO v_patient FROM patients WHERE patient_id_label = 'DEMO-E2E-001';
  SELECT id INTO v_case FROM case_requests WHERE display_id = 'DEMO-CASE-001';
  SELECT id INTO v_org FROM organisations WHERE slug = 'demo-dental-group';
  SELECT id INTO v_circle FROM circles WHERE org_id = v_org;
  SELECT id INTO v_cat FROM product_categories WHERE slug = 'demo-aligner-accessories';
  SELECT id INTO v_product FROM products WHERE category_id = v_cat;
  SELECT id INTO v_take FROM stock_takes WHERE label = 'DEMO stock take - Sep';
  SELECT id INTO v_asset FROM assets WHERE display_id = 'DEMO-ASSET-001';

  DELETE FROM vendor_orders WHERE tracking_number = 'DEMOVENDOR001';
  IF v_patient IS NOT NULL THEN
    SELECT id INTO v_journey FROM journeys WHERE patient_id = v_patient;
    DELETE FROM journey_steps WHERE journey_id = v_journey;
    DELETE FROM journeys WHERE id = v_journey;
    DELETE FROM device_lots WHERE patient_id = v_patient;
    DELETE FROM aligner_treatments WHERE patient_id = v_patient;
    DELETE FROM entity_links WHERE from_id = v_patient OR to_id = v_patient;
    DELETE FROM patient_consents WHERE patient_id = v_patient;
    DELETE FROM expenses WHERE patient_id = v_patient;
    DELETE FROM communications WHERE case_id = v_patient;
    DELETE FROM invoices WHERE invoice_number = 'DEMO-EST-001';
  END IF;

  IF v_asset IS NOT NULL THEN
    DELETE FROM asset_links WHERE asset_id = v_asset;
    DELETE FROM assets WHERE id = v_asset;
  END IF;

  IF v_case IS NOT NULL THEN
    DELETE FROM case_request_items WHERE case_request_id = v_case;
    DELETE FROM case_requests WHERE id = v_case;
  END IF;

  IF v_take IS NOT NULL THEN
    DELETE FROM stock_take_lines WHERE stock_take_id = v_take;
    DELETE FROM stock_takes WHERE id = v_take;
  END IF;

  IF v_product IS NOT NULL THEN
    DELETE FROM product_variants WHERE product_id = v_product;
    DELETE FROM products WHERE id = v_product;
  END IF;
  DELETE FROM product_categories WHERE id = v_cat;

  DELETE FROM kb_lexicon WHERE term LIKE 'DEMO %';
  DELETE FROM kb_documents WHERE title LIKE 'DEMO -%';
  DELETE FROM notifications WHERE title LIKE 'DEMO -%';

  IF v_circle IS NOT NULL THEN
    DELETE FROM circle_resources WHERE circle_id = v_circle;
    DELETE FROM circle_members WHERE circle_id = v_circle;
    DELETE FROM circles WHERE id = v_circle;
  END IF;
  DELETE FROM organisations WHERE id = v_org;

  RAISE NOTICE 'Demo part 2 removed';
END $$;

COMMIT;
