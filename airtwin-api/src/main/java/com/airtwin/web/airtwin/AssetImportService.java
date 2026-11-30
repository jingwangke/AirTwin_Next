package com.airtwin.web.airtwin;
import java.io.*;import java.nio.file.*;import java.security.*;import java.util.*;
import org.springframework.stereotype.Service;import org.springframework.web.multipart.MultipartFile;import com.airtwin.common.exception.ServiceException;
@Service
public class AssetImportService {
 private final AssetImportStore store;private final ImportFiles files;
 public AssetImportService(AssetImportStore store,ImportFiles files){this.store=store;this.files=files;}
 public Map<String,Object> upload(long owner,String project,String key,MultipartFile file)throws IOException{
  String name=file.getOriginalFilename();long size=file.getSize();
  if(key==null||!key.matches("[A-Za-z0-9_-]{1,64}")||size<1||size>IndexedCityMap.MAX_UPLOAD||name==null||name.length()>200||!name.toLowerCase(Locale.ROOT).endsWith(".zip")||name.contains("/")||name.contains("\\")||name.chars().anyMatch(c->c<32))throw new ServiceException("无效的地图文件或请求标识",400);
  var job=store.reserve(owner,project,key,name,size);String id=(String)job.get("id");boolean fresh=Boolean.TRUE.equals(job.get("fresh"));
  if(!fresh&&"UPLOADING".equals(job.get("state")))throw new ServiceException("相同文件正在上传",409);
  try{
   var digest=MessageDigest.getInstance("SHA-256");long received;
   if(fresh){Path target=files.path(id+"/source.part");Files.createDirectories(target.getParent());if(Files.getFileStore(target.getParent()).getUsableSpace()<size+450_000_000L)throw new IOException("Insufficient staging capacity");try(var in=new DigestInputStream(file.getInputStream(),digest);var out=Files.newOutputStream(target)){received=in.transferTo(out);}if(received!=size)throw new IOException("Upload size changed");Files.move(target,files.path(id+"/source.zip"),StandardCopyOption.ATOMIC_MOVE);}
   else{try(var in=new DigestInputStream(file.getInputStream(),digest)){received=in.transferTo(OutputStream.nullOutputStream());}if(received!=size)throw new ServiceException("文件内容不一致",409);}
   String hash=HexFormat.of().formatHex(digest.digest());if(!fresh&&!hash.equals(job.get("sha256")))throw new ServiceException("请求标识已用于其他文件内容",409);
   if(fresh)store.queued(owner,project,id,hash);return store.get(owner,project,id);
  }catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}catch(IOException|RuntimeException e){if(fresh){try{store.uploadFailed(owner,project,id);}catch(Exception ignored){}}throw e;}
 }
}
