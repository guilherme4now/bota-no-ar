import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
export const loadProtegeOperations=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const permission=await context.supabase.rpc('is_platform_admin');
 if(permission.error||permission.data!==true)throw new Error('Acesso restrito à administração da plataforma.');
 const {getProtegeOperations}=await import('./admin.server');
 return getProtegeOperations();
});
