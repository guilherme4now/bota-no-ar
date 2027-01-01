import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptCertificateBundle } from '../lib/nfse-crypto';
const company_id = '11111111-1111-4111-8111-111111111111';
const key = '1'.repeat(50);
const master = 'a'.repeat(64);
const state = vi.hoisted(() => ({ rows: [] as Record<string, any>[], config: {} as Record<string, any>, next: 0, calls: 0, allowed: true, fail: false, readyStatus: 200, scope: 'restricted', pilotCompany: '', pilotCnpj: '', ready102: false, reply102: true, configFail: false, historyFail: false, vaultKey: 'a'.repeat(64) }));
vi.mock('../server/edge/_shim', () => ({
  Deno: { env: { get: (k: string) => ({SUPABASE_URL:'https://test.invalid', SUPABASE_ANON_KEY:'test', NFSE_SIGNER_URL:'https://signer.invalid', NFSE_SIGNER_TOKEN:'test', NFSE_CERT_ENCRYPTION_KEY:state.vaultKey, NFSE_102_PILOT_COMPANY_ID:state.pilotCompany, NFSE_102_PILOT_CNPJ:state.pilotCnpj} as Record<string,string>)[k] }},
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
    rpc: async (fn: string) => ({ data: fn === 'has_company_access' ? state.allowed : ++state.next }),
    from: (table: string) => {
      let operation = 'select', payload: Record<string, any> = {}, filters: Array<(r: Record<string, any>)=>boolean> = [];
      const query = {
        select: () => query, eq: (k: string,v: any) => { filters.push(r => r[k] === v); return query; },
        in: (k: string,v: any[]) => { filters.push(r => v.includes(r[k])); return query; },
        insert: (v: any) => { operation = 'insert'; payload=v; return query; },
        update: (v: any) => { operation = 'update'; payload=v; return query; },
        maybeSingle: async () => execute(false), single: async () => execute(false),
        limit: async () => execute(true),
      };
      function execute(multiple: boolean) {
        if (table === 'nfse_company_configs') return { data: state.configFail ? null : state.config, error: state.configFail ? {message:'internal secret database message'} : null };
        if (state.historyFail) return {data:null,error:{message:'private database error'}};
        if (operation === 'insert') {
          if (state.rows.some(r => r['company_id']===payload['company_id'] && r['idempotency_key']===payload['idempotency_key'])) return { data:null, error:{code:'23505'} };
          const row = { id: '22222222-2222-4222-8222-222222222222', ...payload }; state.rows.push(row); return {data:row,error:null};
        }
        const results=state.rows.filter(r=>filters.every(f=>f(r)));
        if(operation==='update') results.forEach(r=>Object.assign(r,payload));
        return { data: multiple ? results : results[0] || null, error:null };
      }
      return query;
    }
  })
}));
import { handler } from '../server/edge/nfse-api/index';
const request = (idempotency_key: string, path = '/invoices', extra: Record<string,unknown> = {}) => new Request('https://app.invalid/nfse-api'+path, {method:'POST',headers:{authorization:'Bearer test','content-type':'application/json'},body:JSON.stringify({company_id,idempotency_key,competence:'2026-12-30',service_code:'140101',description:'Manutencao preventiva',value_cents:45000,taker:{tax_id:'11222333000181',name:'Cliente'},...extra})});
describe('NFS-e API with mocked DB and signer (no fiscal network)', () => {
  beforeEach(() => {
    vi.useFakeTimers({toFake:['Date']}); vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
    state.rows=[]; state.next=0; state.calls=0; state.allowed=true; state.fail=false; state.readyStatus=200; state.scope='restricted'; state.pilotCompany=''; state.pilotCnpj=''; state.ready102=false; state.reply102=true; state.configFail=false; state.historyFail=false; state.vaultKey='a'.repeat(64);
    state.config={company_id,cnpj:'11222333000181',cert_cnpj:'11222333000181',cert_valid_until:'2027-06-01',environment:'restricted',city_code:'3550308',simples_option:'3',dps_series:'1',encrypted_cert_bundle:encryptCertificateBundle({pfxB64:'test',passphrase:'test'},company_id,master)};
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      if (input.endsWith('/ready')) {
        expect(init?.redirect).toBe('error');
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test');
        return Response.json({ok:true,status:200,mode:'multi-tenant-stateless',scope:state.scope,layout:'1.01',restricted_issue_102:state.ready102}, {status:state.readyStatus});
      }
      if (input.endsWith('/validate-cert')) return Response.json({valid:true,cnpj:'11222333000181',notAfter:'2027-06-01'});
      if (input.endsWith('/preview-102')) {
        expect(JSON.parse(String(init?.body)).xml).toContain('versao="1.02"');
        return Response.json({status:200,layout:'1.02',xsd_valid:true,signed:true,fiscal_submission:false});
      }
      if (input.endsWith('/event-102')) {
        state.calls++; if (state.fail) throw new Error('timeout');
        const body = JSON.parse(String(init?.body));
        expect(body.xml).toContain('versao="1.02"');
        return Response.json({status:201,schema_valid_102:state.reply102,eventoXml:'<evento><chNFSe>'+key+'</chNFSe><e101101></e101101></evento>'});
      }
      if (input.endsWith('/get-102')) {
        const body = JSON.parse(String(init?.body));
        if (body.path.includes('/eventos/')) return Response.json({status:200,schema_valid_102:state.reply102,eventoXml:'<evento><chNFSe>'+key+'</chNFSe><e101101></e101101></evento>'});
        if (body.path.includes('/dps/')) return Response.json({status:200,chaveAcesso:key});
        return Response.json({status:200,chaveAcesso:key,schema_valid_102:state.reply102,nfseXml:'<NFSe><infNFSe Id="NFS'+key+'"><nNFSe>1</nNFSe><DPS><infDPS Id="'+body.dpsId+'"/></DPS></infNFSe></NFSe>'});
      }
      if (input.endsWith('/dps') || input.endsWith('/dps-102')) {
        state.calls++; if(state.fail) throw new Error('timeout');
        const xml=JSON.parse(String(init?.body)).xml; const id=xml.match(/Id="(DPS\d+)"/)[1];
        return Response.json({status:201,schema_valid_102:input.endsWith('/dps-102') && state.reply102,chaveAcesso:key,nfseXml:'<NFSe><infNFSe Id="NFS'+key+'"><nNFSe>1</nNFSe><DPS><infDPS Id="'+id+'"/></DPS></infNFSe></NFSe>'});
      }
      return Response.json({status:404});
    }));
  });
  afterEach(()=> {vi.useRealTimers();vi.unstubAllGlobals();});
  it('distinguishes verified access, wrong token, legacy signer and restricted scope', async () => {
    const config = () => handler(new Request('https://app.invalid/nfse-api/config?company_id='+company_id, {headers:{authorization:'Bearer test'}}));
    expect(await (await config()).json()).toMatchObject({signer_ready:true,signer_status:'verified',signer_scope:'restricted'});
    state.readyStatus=401;
    expect(await (await config()).json()).toMatchObject({signer_ready:false,signer_status:'unauthorized'});
    state.readyStatus=404;
    expect(await (await config()).json()).toMatchObject({signer_ready:false,signer_status:'update_required'});
    state.readyStatus=200; state.config['environment']='production';
    expect(await (await config()).json()).toMatchObject({signer_ready:false,signer_status:'scope_mismatch'});
    expect((await handler(request('operation-a'))).status).toBe(503);
    expect(state.rows).toHaveLength(0); expect(state.calls).toBe(0);
  });
  it('diagnoses HTTPS separately from fiscal tables and vault without disclosing secrets or submitting data', async () => {
    const check = (bearer = true) => handler(new Request('https://app.invalid/nfse-api/diagnostic?company_id='+company_id,
      {headers:bearer ? {authorization:'Bearer test'} : {}}));
    state.configFail=true; state.historyFail=true; state.vaultKey='';
    const res = await check(); expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({signer_status:'verified',signer_scope:'restricted',vault_configured:false,config_readable:false,
      history_readable:false,company_configured:false,fiscal_submission:false});
    expect(JSON.stringify(body)).not.toContain('internal secret');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(state.calls).toBe(0); expect(state.rows).toHaveLength(0); expect(state.next).toBe(0);
    expect((await check(false)).status).toBe(401);
    state.allowed=false; expect((await check()).status).toBe(403);
    state.allowed=true; state.readyStatus=401;
    expect(await (await check()).json()).toMatchObject({signer_status:'unauthorized'});
  });
  it('checks the encrypted saved A1 without fiscal transmission or mutation, even in 2027', async () => {
    const check = () => handler(new Request('https://app.invalid/nfse-api/certificate/check', {method:'POST', headers:{authorization:'Bearer test','content-type':'application/json'}, body:JSON.stringify({company_id})}));
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    expect(await (await check()).json()).toMatchObject({verified:true,environment:'restricted',fiscal_submission:false});
    expect(state.calls).toBe(0); expect(state.rows).toHaveLength(0);
    state.config['encrypted_cert_bundle']='invalid-encrypted-bundle';
    expect((await check()).status).toBe(409);
    state.allowed=false;
    expect((await check()).status).toBe(403);
    expect(state.calls).toBe(0); expect(state.next).toBe(0);
  });
  it('validates a 2027 preview only for authorized managers in restricted scope, without an invoice or number reservation', async () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    const preview = () => handler(new Request('https://app.invalid/nfse-api/preview-102', {method:'POST',headers:{authorization:'Bearer test','content-type':'application/json'},body:JSON.stringify({
      company_id,competence:'2027-01-01',service_code:'140101',description:'Teste estrutural',value_cents:100,
      taker:{tax_id:'11222333000181',name:'Cliente fictício'},
      ibs_cbs:{ind_final:'0',ind_op:'100101',cst:'000',class_trib:'000001'}
    })}));
    expect(await (await preview()).json()).toMatchObject({layout:'1.02',xsd_valid:true,authorized:false,fiscal_submission:false,tax_rules_verified:false});
    state.allowed=false; expect((await preview()).status).toBe(403);
    state.allowed=true; state.config['environment']='production'; expect((await preview()).status).toBe(409);
    expect(state.next).toBe(0);expect(state.rows).toHaveLength(0);expect(state.calls).toBe(0);
  });
  it('claims an identical concurrent operation only once, even with different browser keys', async () => {
    const results = await Promise.all([handler(request('operation-a')),handler(request('operation-b'))]);
    expect(state.calls).toBe(1); expect(state.rows).toHaveLength(1);
    expect(results.map(r=>r.status).every(s=>[200,202,409].includes(s))).toBe(true);
    const retry=await handler(request('operation-c'));expect(retry.status).toBe(200);expect((await retry.json()).idempotent).toBe(true);expect(state.calls).toBe(1);
  });
  it('persistently blocks a blind resend after an uncertain result', async () => {
    state.fail=true; expect((await handler(request('operation-a'))).status).toBe(202);
    expect(state.rows[0]?.['status']).toBe('pending_reconciliation');
    expect((await handler(request('operation-b'))).status).toBe(202);
    expect(state.calls).toBe(1);
  });
  it('blocks 2027, invalid certificate and unauthorized requests before contacting signer', async () => {
    vi.setSystemTime(new Date('2027-01-01T03:01:00Z'));
    expect((await handler(request('operation-a'))).status).toBe(409);
    vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));state.config['cert_cnpj']=null;
    expect((await handler(request('operation-a'))).status).toBe(400);
    state.allowed=false;expect((await handler(request('operation-a'))).status).toBe(403);
    expect(state.calls).toBe(0);expect(state.rows).toHaveLength(0);
  });
  const enablePilot = () => {
    state.pilotCompany=company_id; state.pilotCnpj='11222333000181'; state.ready102=true;
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
  };
  const pilotRequest = (extra: Record<string,unknown> = {}) => new Request('https://app.invalid/nfse-api/invoices/test-102', {
    method:'POST',headers:{authorization:'Bearer test','content-type':'application/json'},
    body:JSON.stringify({company_id,competence:'2027-01-01',service_code:'140101',description:'Teste homologação',
      value_cents:100,taker:{tax_id:'11222333000181',name:'Cliente de teste'},
      ibs_cbs:{ind_final:'0',ind_op:'100101',cst:'000',class_trib:'000001'},confirm_test:true,...extra}),
  });
  const pilotAction = (path: string, extra: Record<string,unknown> = {}) => handler(new Request('https://app.invalid/nfse-api/invoices/'+path,{
    method:'POST',headers:{authorization:'Bearer test','content-type':'application/json'},body:JSON.stringify({company_id,invoice_id:'22222222-2222-4222-8222-222222222222',...extra})
  }));
  it('does not transmit a 1.02 test without two allowlists, authorization and restricted configuration', async () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    expect((await handler(pilotRequest())).status).toBe(403);
    enablePilot(); state.allowed=false; expect((await handler(pilotRequest())).status).toBe(403);
    state.allowed=true; state.ready102=false; expect((await handler(pilotRequest())).status).toBe(503);
    state.ready102=true; state.config['environment']='production'; expect((await handler(pilotRequest())).status).toBe(403);
    state.config['environment']='restricted'; state.pilotCnpj='00000000000000'; expect((await handler(pilotRequest())).status).toBe(403);
    state.pilotCnpj='11222333000181'; expect((await handler(pilotRequest({confirm_test:false}))).status).toBe(400);
    expect(state.calls).toBe(0); expect(state.rows).toHaveLength(0);
  });
  it('claims at most one test per company even across concurrent distinct payloads, keeping production blocked', async () => {
    enablePilot();
    const results = await Promise.all([handler(pilotRequest()),handler(pilotRequest({value_cents:200}))]);
    expect(results.map(r=>r.status).every(s=>[200,202,409].includes(s))).toBe(true);
    expect(state.calls).toBe(1); expect(state.rows).toHaveLength(1);
    expect(state.rows[0]?.['status']).toBe('authorized');
    expect((await handler(pilotRequest({value_cents:300}))).status).toBe(200);
    expect(state.calls).toBe(1);
    expect((await handler(request('production-legacy'))).status).toBe(409);
    expect(state.calls).toBe(1);
  });
  it('never authorizes an unvalidated 1.02 response; reconciles without resubmission', async () => {
    enablePilot(); state.reply102=false;
    expect((await handler(pilotRequest())).status).toBe(202);
    expect(state.rows[0]?.['status']).toBe('pending_reconciliation');
    expect((await pilotAction('reconcile')).status).toBe(202);
    state.reply102=true;
    expect((await pilotAction('reconcile')).status).toBe(200);
    expect(state.rows[0]?.['status']).toBe('authorized'); expect(state.calls).toBe(1);
  });
  it('cancels the restricted pilot only once and requires validated confirmation', async () => {
    enablePilot(); expect((await handler(pilotRequest())).status).toBe(200);
    state.reply102=false;
    expect((await pilotAction('cancel',{reason_code:'1',reason:'Cancelamento de teste controlado'})).status).toBe(202);
    expect((await pilotAction('cancel',{reason_code:'1',reason:'Cancelamento de teste controlado'})).status).toBe(400);
    expect(state.calls).toBe(2);
    state.reply102=true;
    expect((await pilotAction('reconcile')).status).toBe(200);
    expect(state.rows[0]?.['status']).toBe('cancelled');expect(state.calls).toBe(2);
  });

});
