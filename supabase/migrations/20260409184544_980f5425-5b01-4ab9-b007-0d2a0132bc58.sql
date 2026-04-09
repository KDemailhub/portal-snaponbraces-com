INSERT INTO notification_templates (event_type, title_template, body_template, is_email_enabled)
VALUES 
  ('shipment_created', 'Shipment Created', 'A shipment has been created for {{patient_name}}. Tracking: {{tracking_number}}', true),
  ('shipment_delivered', 'Shipment Delivered', '{{patient_name}} shipment has been delivered successfully.', true),
  ('low_stock_alert', '⚠️ Low Stock: {{item_name}}', '{{item_name}} stock is at {{current_stock}} (minimum: {{min_stock}}). Please restock.', true),
  ('stage_backward', '⚠️ Stage Reverted: {{job_id}}', '{{user_name}} moved {{job_id}} backward from {{from_stage}} to {{to_stage}}. Reason: {{reason}}', true),
  ('invoice_status_changed', 'Invoice {{action}}: {{patient_name}}', 'Invoice for {{patient_name}} has been {{action}}.', true),
  ('case_converted', 'Case Converted: {{patient_name}}', 'Case request for {{patient_name}} has been converted to a project.', true)
ON CONFLICT DO NOTHING;