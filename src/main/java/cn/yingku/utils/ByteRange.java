package cn.yingku.utils;
public record ByteRange(long start,long end) {
 public long length(){return end-start+1;}
 public static ByteRange parse(String header,long size){
  if(size<=0)throw new IllegalArgumentException();
  if(header==null)return new ByteRange(0,size-1);
  if(!header.matches("bytes=\\d*-\\d*"))throw new IllegalArgumentException();
  String[] parts=header.substring(6).split("-",-1);
  long start,end;
  if(parts[0].isEmpty()){long suffix=Long.parseLong(parts[1]);if(suffix<=0)throw new IllegalArgumentException();start=Math.max(0,size-suffix);end=size-1;}
  else{start=Long.parseLong(parts[0]);end=parts[1].isEmpty()?size-1:Math.min(Long.parseLong(parts[1]),size-1);}
  if(start>=size||start>end)throw new IllegalArgumentException();return new ByteRange(start,end);
 }
}
