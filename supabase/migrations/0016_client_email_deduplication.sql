-- 0016_client_email_deduplication.sql
-- Normalize client email uniqueness per tenant. Blank emails remain repeatable.
CREATE UNIQUE INDEX IF NOT EXISTS clients_user_email_lower_uidx
  ON public.clients (user_id, lower(email))
  WHERE coalesce(email, '') <> '';

CREATE OR REPLACE FUNCTION public.convert_lead_to_client(p_user_id uuid,p_lead_id uuid)
RETURNS TABLE(client_id uuid,project_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_lead public.leads%ROWTYPE;
  v_client_id uuid;
  v_project_id uuid;
BEGIN
  SELECT l.* INTO v_lead
  FROM public.leads l
  WHERE l.id=p_lead_id AND l.user_id=p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'lead not found'; END IF;

  -- A previous conversion is authoritative even for leads without an email.
  SELECT p.id,p.client_id INTO v_project_id,v_client_id
  FROM public.projects p
  WHERE p.user_id=p_user_id AND p.lead_id=p_lead_id
  ORDER BY p.created_at ASC
  LIMIT 1;
  IF v_project_id IS NOT NULL THEN
    RETURN QUERY SELECT v_client_id,v_project_id;
    RETURN;
  END IF;

  IF nullif(trim(v_lead.email),'') IS NOT NULL THEN
    INSERT INTO public.clients(user_id,first_name,last_name,email,phone)
    VALUES(v_lead.user_id,v_lead.first_name,v_lead.last_name,v_lead.email,v_lead.phone)
    ON CONFLICT (user_id, (lower(email)))
      WHERE coalesce(email, '') <> ''
    DO NOTHING;

    SELECT c.id INTO v_client_id
    FROM public.clients c
    WHERE c.user_id=p_user_id AND lower(c.email)=lower(v_lead.email)
    ORDER BY c.created_at ASC
    LIMIT 1;
  ELSE
    INSERT INTO public.clients(user_id,first_name,last_name,email,phone)
    VALUES(v_lead.user_id,v_lead.first_name,v_lead.last_name,v_lead.email,v_lead.phone)
    RETURNING id INTO v_client_id;
  END IF;

  INSERT INTO public.projects(user_id,client_id,lead_id,title,status,est_value,scope)
  VALUES(p_user_id,v_client_id,p_lead_id,
    coalesce(nullif(v_lead.first_name||' '||v_lead.last_name,' '),v_lead.email)||' — '||v_lead.service||' job',
    'new',v_lead.estimated_value,v_lead.message)
  RETURNING id INTO v_project_id;

  RETURN QUERY SELECT v_client_id,v_project_id;
END $$;
REVOKE ALL ON FUNCTION public.convert_lead_to_client(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.convert_lead_to_client(uuid,uuid) TO service_role;
