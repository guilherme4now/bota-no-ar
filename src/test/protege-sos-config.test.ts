import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const db=vi.hoisted(()=>({limit:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from:()=>({select:()=>({eq:()=>({limit:db.limit})})})}}));
import { dedicatedConfig } from '@/lib/protege/sos.server';
const user='11111111-1111-4111-8111-111111111111';
beforeEach(()=>{
  db.limit.mockReset().mockResolvedValue({data:[],error:null});
  vi.stubEnv('PROTEGE_SOS_ENABLED','true');
  vi.stubEnv('PROTEGE_SOS_ALLOWED_USERS',user);
  vi.stubEnv('PROTEGE_EVOLUTION_URL','https://evolution.invalid');
  vi.stubEnv('PROTEGE_EVOLUTION_API_KEY','fake-test-key');
  vi.stubEnv('PROTEGE_EVOLUTION_INSTANCE','protege-pilot');
});
afterEach(()=>vi.unstubAllEnvs());
describe('Dedicated Evolution authorization',()=>{
  it('requires explicit enabling and account allowlist',async()=>{
    expect(await dedicatedConfig('other-user')).toBeNull();
    vi.stubEnv('PROTEGE_SOS_ENABLED','false');
    expect(await dedicatedConfig(user)).toBeNull();
    expect(db.limit).not.toHaveBeenCalled();
  });
  it('does not fall back to a shared Evolution instance or key',async()=>{
    vi.stubEnv('PROTEGE_EVOLUTION_INSTANCE','scale-company');
    expect(await dedicatedConfig(user)).toBeNull();
    vi.stubEnv('PROTEGE_EVOLUTION_INSTANCE','protege-pilot');
    vi.stubEnv('PROTEGE_EVOLUTION_API_KEY','');
    vi.stubEnv('EVOLUTION_API_KEY','shared-test-key');
    expect(await dedicatedConfig(user)).toBeNull();
    expect(db.limit).not.toHaveBeenCalled();
  });
  it('rejects registered company instances and fails closed if registry is unavailable',async()=>{
    db.limit.mockResolvedValueOnce({data:[{id:'company-instance'}],error:null});
    expect(await dedicatedConfig(user)).toBeNull();
    db.limit.mockResolvedValueOnce({data:null,error:{message:'unavailable'}});
    expect(await dedicatedConfig(user)).toBeNull();
    expect(await dedicatedConfig(user)).toMatchObject({instance:'protege-pilot'});
  });
});
