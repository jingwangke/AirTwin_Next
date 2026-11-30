package com.airtwin.web.airtwin;
import java.io.*;import java.nio.file.*;import java.util.*;import java.util.concurrent.*;import java.util.concurrent.atomic.AtomicBoolean;
import com.airtwin.web.airtwin.mapper.*;import org.springframework.stereotype.Component;import org.springframework.scheduling.annotation.Scheduled;import jakarta.annotation.PreDestroy;
@Component
public class AssetImportWorker {
 private final AssetImportStore store;private final ImportFiles files;private final AirTwinImportMapper mapper;private final AirTwinAssetMapper assets;
 private final ExecutorService pool=Executors.newFixedThreadPool(2);private final Semaphore slots=new Semaphore(2);private final AtomicBoolean stopping=new AtomicBoolean();
 public AssetImportWorker(AssetImportStore store,ImportFiles files,AirTwinImportMapper mapper,AirTwinAssetMapper assets){this.store=store;this.files=files;this.mapper=mapper;this.assets=assets;}
 @Scheduled(fixedDelay=1000,initialDelay=10000) public void tick(){if(stopping.get()||!slots.tryAcquire())return;try{var job=store.claim();if(job==null){slots.release();return;}pool.execute(()->{try{run(job);}finally{slots.release();}});}catch(RuntimeException e){slots.release();throw e;}}
 private void run(Map<String,Object> job){String id=(String)job.get("id"),token=(String)job.get("lease_token"),base=id+"/"+token+"/entries";var paths=new ArrayList<String>();long start=System.nanoTime();
  try(var raw=Files.newInputStream(files.path(id+"/source.zip"))){
   var digest=java.security.MessageDigest.getInstance("SHA-256");var in=new java.security.DigestInputStream(raw,digest);
   byte[] manifest=IndexedCityMap.importZip(new FilterInputStream(in){@Override public void close(){}},(path,bytes)->{if(stopping.get()||Thread.currentThread().isInterrupted()||System.nanoTime()-start>TimeUnit.MINUTES.toNanos(15))throw new IllegalStateException("Import interrupted");store.progress(id,token,Math.min(95,paths.size()/22));try{files.write(base+"/"+path,bytes);}catch(IOException e){throw new UncheckedIOException(e);}paths.add(path);});
   in.transferTo(OutputStream.nullOutputStream());if(!HexFormat.of().formatHex(digest.digest()).equals(job.get("sha256")))throw new IllegalStateException("Staged source checksum mismatch");
   store.progress(id,token,98);store.publish(job,base,manifest,paths);
  }catch(Exception e){store.failed(id,token,e instanceof com.airtwin.common.exception.ServiceException?Objects.toString(e.getMessage(),"导入失败").substring(0,Math.min(900,Objects.toString(e.getMessage(),"").length())):"地图导入失败："+e.getClass().getSimpleName());}
 }
 @Scheduled(fixedDelay=60000,initialDelay=15000) public void clean()throws IOException{
  store.reap();for(Path dir:files.folders()){String id=dir.getFileName().toString();if(!id.matches("[0-9a-f-]{36}"))continue;var rows=mapper.internal(id);
   if(rows.isEmpty()){if(Files.getLastModifiedTime(dir).toMillis()<System.currentTimeMillis()-TimeUnit.MINUTES.toMillis(30))files.remove(id);continue;}
   var row=rows.get(0);String state=(String)row.get("state");if(Set.of("FAILED","CANCELLED").contains(state)){files.remove(id);continue;}
   if("SUCCEEDED".equals(state)){if(assets.selectAsset(id,(String)row.get("project_id"),false).isEmpty()){files.remove(id);continue;}files.remove(id+"/source.zip");files.remove(id+"/source.part");String keep=((String)row.get("storage_path")).split("/")[1];try(var children=Files.list(dir)){for(Path child:children.toList())if(Files.isDirectory(child,LinkOption.NOFOLLOW_LINKS)&&!child.getFileName().toString().equals(keep))files.remove(id+"/"+child.getFileName());}}
  }
 }
 @PreDestroy public void close(){stopping.set(true);pool.shutdownNow();}
}
