type StorageEntry={name:string;id:string|null};
export interface PurgeStorage {
  list(prefix:string,options:{limit:number;offset:number;sortBy:{column:'name';order:'asc'}}):Promise<{data:StorageEntry[]|null;error:unknown}>;
  remove(paths:string[]):Promise<{error:unknown}>;
}
function safeName(name:string):boolean{return !!name&&name!=='.'&&name!=='..'&&!name.includes('/')&&!name.includes('\\');}
/** Collect before deleting to avoid offset skipping. Includes nested or interrupted uploads. */
export async function collectVaultPaths(storage:PurgeStorage,userId:string):Promise<string[]>{
  if(!/^[0-9a-f-]{36}$/i.test(userId))throw new Error('Conta inválida.');
  const dirs=[userId], paths:string[]=[];
  for(let i=0;i<dirs.length;i++){
    const dir=dirs[i]!;
    for(let offset=0;;offset+=100){
      const page=await storage.list(dir,{limit:100,offset,sortBy:{column:'name',order:'asc'}});
      if(page.error||!page.data)throw new Error('Não foi possível consultar todos os documentos.');
      for(const row of page.data){
        if(!safeName(row.name))throw new Error('Caminho de documento inválido.');
        const path=`${dir}/${row.name}`;
        if(row.id===null)dirs.push(path);else paths.push(path);
        if(dirs.length+paths.length>20000)throw new Error('Muitos documentos. Solicite apoio para a exclusão completa.');
      }
      if(page.data.length<100)break;
    }
  }
  return paths;
}
export async function eraseVault(storage:PurgeStorage,userId:string){
  const paths=await collectVaultPaths(storage,userId);
  for(let i=0;i<paths.length;i+=100){
    const r=await storage.remove(paths.slice(i,i+100));
    if(r.error)throw new Error('Exclusão de documentos incompleta. Tente novamente.');
  }
  if((await collectVaultPaths(storage,userId)).length)throw new Error('Ainda existem documentos. Feche outras janelas e tente novamente.');
}
