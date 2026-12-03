package cn.yingku.entity;
/** Internal durable cleanup ticket; never returned from the API. */
public class RetiredVideoFile {
 public long id,ownerId,fileSize;
 public String filePath,contentSha256;
}
