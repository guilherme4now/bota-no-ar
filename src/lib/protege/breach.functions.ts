import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
export const loadBreach=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const {breachAvailability}=await import('./breach.server');return breachAvailability(context.userId);
});
export const checkBreach=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>z.object({confirmed:z.literal(true)}).strict().parse(input)).handler(async({context})=>{
 const {checkOwnEmail}=await import('./breach.server');return checkOwnEmail(context.userId);
});
