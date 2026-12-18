import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { checkScaleLegalSources } from './scale-legal-sources';

export const consultScaleLegalSources = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async () => checkScaleLegalSources());
