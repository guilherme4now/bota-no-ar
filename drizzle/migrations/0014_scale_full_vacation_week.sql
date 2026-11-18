DO $$ DECLARE definition text;BEGIN
 definition=pg_get_functiondef('public.commit_scale_week(uuid,uuid,uuid,date,jsonb,jsonb,integer,uuid,integer,boolean)'::regprocedure);
 IF position('OR jsonb_array_length(p_assignments)=0' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected commit guard';END IF;
 definition=replace(definition,' OR jsonb_array_length(p_assignments)=0','');
 EXECUTE definition;
END;$$;