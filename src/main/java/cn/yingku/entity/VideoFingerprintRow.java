package cn.yingku.entity;

/** Owner-only fingerprint inventory. No filesystem path or content digest is exposed. */
public class VideoFingerprintRow {
 public Long id,canonicalId;
 public String title;
 public long fileSize;
 public boolean mergeable;
}
