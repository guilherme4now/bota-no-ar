import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
export const loadReminderStatus=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const {reminderStatus}=await import('./reminders.server');return reminderStatus(context.userId);
});
export const saveReminderConsent=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((input:unknown)=>z.object({enabled:z.boolean()}).strict().parse(input)).handler(async({context,data})=>{
  const {setReminderConsent}=await import('./reminders.server');return setReminderConsent(context.userId,data.enabled);
});
