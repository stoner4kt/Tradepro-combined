-- End-to-end smoke coverage for privileged RPCs on a clean local Supabase DB.
-- All mutations are rolled back; RPC calls run with the service_role privilege.
BEGIN;
CREATE TEMP TABLE rpc_smoke_fixture (user_id uuid NOT NULL, lead_id uuid NOT NULL);
WITH new_user AS (
  INSERT INTO auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  VALUES (gen_random_uuid(), 'authenticated', 'authenticated',
    'rpc-smoke-' || gen_random_uuid()::text || '@example.test', '', now(), '{}'::jsonb, now(), now())
  RETURNING id
), new_lead AS (
  INSERT INTO public.leads (user_id, first_name, last_name, email, service, message, source, status, estimated_value)
  SELECT id, 'RPC', 'Smoke', 'rpc-smoke-lead-' || id::text || '@example.test',
    'other', 'CI RPC smoke fixture', 'widget', 'new', 125.00
  FROM new_user
  RETURNING user_id, id
)
INSERT INTO rpc_smoke_fixture (user_id, lead_id) SELECT user_id, id FROM new_lead;
GRANT SELECT ON rpc_smoke_fixture TO service_role;
SET LOCAL ROLE service_role;
DO $$
DECLARE
  fixture record;
  invoice_one record;
  invoice_two record;
  quote_one record;
  quote_two record;
  conversion_one record;
  conversion_two record;
  client_count integer;
BEGIN
  SELECT * INTO STRICT fixture FROM rpc_smoke_fixture;
  SELECT * INTO STRICT invoice_one FROM invoicing.mint_document_number(fixture.user_id, 'invoice');
  SELECT * INTO STRICT invoice_two FROM invoicing.mint_document_number(fixture.user_id, 'invoice');
  IF invoice_one.id = invoice_two.id OR invoice_one.number = invoice_two.number THEN
    RAISE EXCEPTION 'invoice numbering did not advance: %, %', invoice_one.number, invoice_two.number;
  END IF;
  SELECT * INTO STRICT quote_one FROM invoicing.mint_document_number(fixture.user_id, 'quote');
  SELECT * INTO STRICT quote_two FROM invoicing.mint_document_number(fixture.user_id, 'quote');
  IF quote_one.id = quote_two.id OR quote_one.number = quote_two.number THEN
    RAISE EXCEPTION 'quote numbering did not advance: %, %', quote_one.number, quote_two.number;
  END IF;
  SELECT * INTO STRICT conversion_one FROM public.convert_lead_to_client(fixture.user_id, fixture.lead_id);
  SELECT * INTO STRICT conversion_two FROM public.convert_lead_to_client(fixture.user_id, fixture.lead_id);
  IF conversion_one.client_id IS DISTINCT FROM conversion_two.client_id
     OR conversion_one.project_id IS DISTINCT FROM conversion_two.project_id THEN
    RAISE EXCEPTION 'repeated conversion returned different ids';
  END IF;
  SELECT count(*) INTO client_count FROM public.clients c
  WHERE c.user_id=fixture.user_id
    AND lower(c.email)=lower('rpc-smoke-lead-' || fixture.user_id::text || '@example.test');
  IF client_count <> 1 THEN
    RAISE EXCEPTION 'expected one client after repeated conversion, found %', client_count;
  END IF;
END $$;
RESET ROLE;
ROLLBACK;
