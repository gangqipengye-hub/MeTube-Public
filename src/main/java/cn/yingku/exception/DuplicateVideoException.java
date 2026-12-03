package cn.yingku.exception;

/** Distinguish a verified content match from unrelated database conflicts. */
public final class DuplicateVideoException extends AppException {
 public DuplicateVideoException(){super(409,"相同视频内容已存在，已跳过导入");}
}
