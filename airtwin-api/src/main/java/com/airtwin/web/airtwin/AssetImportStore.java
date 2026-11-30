package com.airtwin.web.airtwin;
import java.util.*;import com.airtwin.web.airtwin.mapper.*;import com.airtwin.common.exception.ServiceException;
import org.springframework.stereotype.Service;import org.springframework.transaction.annotation.*;
@Service
public class AssetImportStore {
 private final AirTwinImportMapper mapper;private final AirTwinAssetMapper assets;private final AssetService service;private final CapacityService capacity;private final AirTwinJobMapper jobs;
 public AssetImportStore(AirTwinImportMapper mapper,AirTwinAssetMapper assets,AssetService service,CapacityService capacity,AirTwinJobMapper jobs){this.mapper=mapper;this.assets=assets;this.service=service;this.capacity=capacity;this.jobs=jobs;}
 private void owned(long owner,String project,boolean lock){if(assets.selectOwnedProject(project,owner,lock).isEmpty())throw new ServiceException("项目不存在",404);}
 @Transactional public Map<String,Object> reserve(long owner,String project,String key,String filename,long size){
  jobs.lockOwner(owner);owned(owner,project,true);var previous=mapper.byKey(owner,key);if(!previous.isEmpty()){var row=previous.get(0);if(!project.equals(row.get("project_id"))||!filename.equals(row.get("filename"))||size!=((Number)row.get("byte_size")).longValue())throw new ServiceException("导入请求标识已用于其他文件",409);return row;}
  var usage=service.usage(owner,project);if(((Number)usage.get("remainingFiles")).longValue()<1||((Number)usage.get("remainingBytes")).longValue()<size)throw new ServiceException("项目文件配额不足",409);
  String id=UUID.randomUUID().toString();mapper.insert(id,project,owner,key,filename,size);capacity.reserve("IMPORT",id);var created=mapper.find(id,project,owner,false).get(0);created.put("fresh",true);return created;
 }
 @Transactional(readOnly=true) public Map<String,Object> get(long owner,String project,String id){owned(owner,project,false);var rows=mapper.find(id,project,owner,false);if(rows.isEmpty())throw new ServiceException("导入不存在",404);return publicRow(rows.get(0));}
 @Transactional(readOnly=true) public List<Map<String,Object>> list(long owner,String project){owned(owner,project,false);return mapper.list(owner,project).stream().map(this::publicRow).toList();}
 private Map<String,Object> publicRow(Map<String,Object> row){var copy=new LinkedHashMap<>(row);for(String key:List.of("lease_token","lease_until","storage_path","request_key"))copy.remove(key);return copy;}
 @Transactional public void queued(long owner,String project,String id,String hash){owned(owner,project,true);mapper.queued(id,hash);}
 @Transactional public void uploadFailed(long owner,String project,String id){owned(owner,project,true);var row=mapper.find(id,project,owner,true);if(!row.isEmpty()&&"UPLOADING".equals(row.get(0).get("state")))mapper.finish(id,"FAILED",null,null,"上传中断");}
 @Transactional public void cancel(long owner,String project,String id){owned(owner,project,true);if(mapper.find(id,project,owner,true).isEmpty())throw new ServiceException("导入不存在",404);mapper.cancel(id);}
 @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> claim(){var rows=mapper.next();if(rows.isEmpty())return null;var row=rows.get(0);String token=UUID.randomUUID().toString();mapper.claim((String)row.get("id"),token);row.put("lease_token",token);return row;}
 private Map<String,Object> leased(String id,String token){var rows=mapper.leased(id,token);if(rows.isEmpty())throw new ServiceException("导入租约已失效",409);return rows.get(0);}
 @Transactional public void progress(String id,String token,int progress){var row=leased(id,token);if("CANCEL_REQUESTED".equals(row.get("state")))throw new ServiceException("导入已取消",409);mapper.progress(id,token,progress);}
 @Transactional public void publish(Map<String,Object> job,String path,byte[] manifest,List<String> entries){
  String id=(String)job.get("id"),project=(String)job.get("project_id"),token=(String)job.get("lease_token");long owner=((Number)job.get("owner_id")).longValue();owned(owner,project,true);var row=leased(id,token);
  if("CANCEL_REQUESTED".equals(row.get("state"))){mapper.finish(id,"CANCELLED",null,null,null);return;}
  assets.insertAsset(id,project,(String)row.get("filename"),CityMapArchive.KIND,"application/zip",((Number)row.get("byte_size")).longValue(),(String)row.get("sha256"),manifest);
  assets.indexMap(id,project,manifest);assets.insertFileEntries(id,path,entries);mapper.finish(id,"SUCCEEDED",id,path,null);
 }
 @Transactional public void failed(String id,String token,String message){var rows=mapper.leased(id,token);if(rows.isEmpty())return;String state="CANCEL_REQUESTED".equals(rows.get(0).get("state"))?"CANCELLED":"FAILED";mapper.finish(id,state,null,null,message);}
 @Transactional public void reap(){mapper.reap();}
}
