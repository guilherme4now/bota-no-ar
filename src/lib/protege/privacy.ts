const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Only the authenticated owner's asset folder can be referenced in metadata. */
export function isPrivateAssetPath(path:string,userId:string,assetId:string):boolean {
 const parts=path.split('/');
 return parts.length===3&&parts[0]===userId&&parts[1]===assetId&&parts.every(part=>uuidPattern.test(part));
}
