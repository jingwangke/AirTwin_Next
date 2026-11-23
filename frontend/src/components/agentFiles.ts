/** File routing only; the upload service remains responsible for validation and quotas. */
export async function agentAssetKind(file:File):Promise<string> {
  const name=file.name.toLowerCase();
  if(name.endsWith('.xlsx'))return 'BASE_STATIONS_XLSX';
  if(name.endsWith('.geojson')||name.endsWith('.json'))return 'BUILDINGS_GEOJSON';
  if(!name.endsWith('.zip'))throw new Error(`不支持 ${file.name}，请使用 XLSX、GeoJSON 或 ZIP 文件。`);
  // Inspect central-directory names without loading a large city archive into memory.
  const tail=new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
  for(let p=tail.byteLength-22;p>=0;p--){
    if(tail.getUint32(p,true)!==0x06054b50)continue;
    if(p+22+tail.getUint16(p+20,true)!==tail.byteLength)continue;
    const length=tail.getUint32(p+12,true),offset=tail.getUint32(p+16,true);
    if(length>8_000_000||offset+length>file.size)break;
    const bytes=new Uint8Array(await file.slice(offset,offset+length).arrayBuffer()),view=new DataView(bytes.buffer);
    for(let c=0;c+46<=bytes.length;){
      if(view.getUint32(c,true)!==0x02014b50)break;
      const size=view.getUint16(c+28,true),extra=view.getUint16(c+30,true),comment=view.getUint16(c+32,true);
      if(c+46+size+extra+comment>bytes.length)break;
      if(new TextDecoder().decode(bytes.subarray(c+46,c+46+size)).toLowerCase().endsWith('.shp'))return 'BUILDINGS_SHP_ZIP';
      c+=46+size+extra+comment;
    }
    break;
  }
  return 'CITY_MAP_ZIP';
}
