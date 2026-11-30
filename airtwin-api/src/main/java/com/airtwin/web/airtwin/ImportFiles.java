package com.airtwin.web.airtwin;
import java.io.*;import java.nio.file.*;import java.util.*;
import org.springframework.stereotype.Component;import org.springframework.beans.factory.annotation.Value;
/** Shared durable volume; paths always originate from generated UUIDs and validated ZIP entries. */
@Component
public class ImportFiles {
 private final Path root;
 public ImportFiles(@Value("${ASSET_IMPORT_ROOT:/app/runtime/uploads/imports}") String root)throws IOException{this.root=Path.of(root).toAbsolutePath().normalize();Files.createDirectories(this.root);}
 Path path(String relative){Path p=root.resolve(relative).normalize();if(!p.startsWith(root)||p.equals(root))throw new IllegalArgumentException("Invalid import path");return p;}
 void write(String relative,byte[] bytes)throws IOException{Path p=path(relative);Files.createDirectories(p.getParent());try(var channel=java.nio.channels.FileChannel.open(p,StandardOpenOption.CREATE,StandardOpenOption.TRUNCATE_EXISTING,StandardOpenOption.WRITE)){var buffer=java.nio.ByteBuffer.wrap(bytes);while(buffer.hasRemaining())channel.write(buffer);channel.force(true);}}
 public byte[] read(String relative)throws IOException{return Files.readAllBytes(path(relative));}
 void remove(String relative)throws IOException{Path p=path(relative);if(!Files.exists(p,LinkOption.NOFOLLOW_LINKS))return;try(var walk=Files.walk(p)){for(Path item:walk.sorted(Comparator.reverseOrder()).toList())Files.deleteIfExists(item);}}
 List<Path> folders()throws IOException{try(var rows=Files.list(root)){return rows.filter(p->Files.isDirectory(p,LinkOption.NOFOLLOW_LINKS)).toList();}}
}
