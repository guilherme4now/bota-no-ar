import { describe,it,expect,vi } from 'vitest';
import { collectVaultPaths,eraseVault,type PurgeStorage } from '@/lib/protege/purge';
const uid='11111111-1111-4111-8111-111111111111';
describe('Protege private vault deletion',()=>{
  it('paginates and removes all nested objects without touching another prefix',async()=>{
    let files=Array.from({length:205},(_,i)=>({name:String(i).padStart(3,'0'),id:String(i)}));
    const storage:PurgeStorage={list:vi.fn(async (prefix,opt)=>({
      data:prefix===uid?(files.length?[{name:'nested',id:null}]:[]):prefix===uid+'/nested'?files.slice(opt.offset,opt.offset+opt.limit):[],error:null,
    })),remove:vi.fn(async paths=>{files=files.filter(f=>!paths.includes(uid+'/nested/'+f.name));return {error:null};})};
    await eraseVault(storage,uid);
    expect(files).toHaveLength(0);
    expect(storage.remove).toHaveBeenCalledTimes(3);
  });
  it('rejects traversal and does not delete anything when listing fails',async()=>{
    const remove=vi.fn();
    await expect(eraseVault({list:async()=>({data:[{name:'../other',id:'1'}],error:null}),remove},uid)).rejects.toThrow();
    await expect(eraseVault({list:async()=>({data:null,error:'down'}),remove},uid)).rejects.toThrow();
    expect(remove).not.toHaveBeenCalled();
  });
  it('does not report success if storage still lists a file',async()=>{
    const s={list:async()=>({data:[{name:'file',id:'1'}],error:null}),remove:async()=>({error:null})};
    await expect(eraseVault(s,uid)).rejects.toThrow('Ainda existem');
    expect(await collectVaultPaths(s,uid)).toEqual([uid+'/file']);
  });
});
