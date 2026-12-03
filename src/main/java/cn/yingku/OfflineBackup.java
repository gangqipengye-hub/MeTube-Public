package cn.yingku;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.*;
import java.util.*;
import java.util.stream.Stream;

/** Cold copy only. Does not connect to MySQL, overwrite a backup, or restore into a live library. */
public final class OfflineBackup {
 static final String CLEAN_MARKER = ".desktop-clean";
 static final String CLEAN_VALUE = "metube-clean-shutdown-v1\n";
 static final String MANIFEST = "manifest.sha256";
 private static final List<String> FILES = List.of("desktop.properties", "mysql/client.ini", CLEAN_MARKER);
 private static final List<String> TREES = List.of("mysql/data", "media");

 private OfflineBackup() {}
 public static void main(String[] args) {
  try {
   if (args.length == 3 && args[0].equals("create")) create(Path.of(args[1]), Path.of(args[2]));
   else if (args.length == 2 && args[0].equals("verify")) verify(Path.of(args[1]));
   else if (args.length == 3 && args[0].equals("restore")) restore(Path.of(args[1]), Path.of(args[2]));
   else throw new IOException("Usage: OfflineBackup create <desktop-data> <new-backup-directory> | verify <backup-directory> | restore <backup-directory> <new-desktop-data>");
   System.out.println("Offline backup operation verified.");
  } catch (Exception failure) {
   System.err.println("Offline backup refused: " + failure.getMessage());
   System.exit(1);
  }
 }

 static void create(Path input, Path destination) throws IOException {
  Path source = checkedDirectory(input);
  if (Files.exists(source.resolve(MANIFEST), LinkOption.NOFOLLOW_LINKS))
   throw new IOException("Use restore or verify for a backup directory.");
  Path target = newDestination(source, destination);
  try (DesktopDataLock lock = DesktopDataLock.tryAcquire(source)) {
   if (lock == null) throw new IOException("Desktop data is in use.");
   requireClean(source);
   copyVerified(source, target, inventory(source), true);
  }
 }

 /** Materialize a verified backup into a NEW library. The backup itself stays untouched. */
 static void restore(Path input, Path destination) throws IOException {
  Path source = checkedDirectory(input);
  Path target = newDestination(source, destination);
  String expected = verifiedManifest(source);
  copyVerified(source, target, expected, false);
 }

 private static Path newDestination(Path source, Path destination) throws IOException {
  Path absolute = destination.toAbsolutePath().normalize();
  Path parent = checkedDirectory(absolute.getParent());
  Path target = parent.resolve(absolute.getFileName());
  if (target.startsWith(source) || source.startsWith(target) || Files.exists(target, LinkOption.NOFOLLOW_LINKS))
   throw new IOException("Destination must be a new directory outside the source.");
  return target;
 }

 private static void copyVerified(Path source, Path target, String expected, boolean backup) throws IOException {
  Path stage = Files.createTempDirectory(target.getParent(), ".metube-copy-");
  try {
   for (Path relative : entries(source)) {
    Path original = source.resolve(relative), copy = stage.resolve(relative);
    if (Files.isDirectory(original, LinkOption.NOFOLLOW_LINKS)) {
     Files.createDirectories(copy);
    } else {
     Files.createDirectories(copy.getParent());
     Files.copy(original, copy, LinkOption.NOFOLLOW_LINKS);
    }
   }
   if (!expected.equals(inventory(stage)) || !expected.equals(inventory(source)))
    throw new IOException("Source changed or copy verification failed.");
   if (backup) Files.writeString(stage.resolve(MANIFEST), expected, StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
   else if (!expected.equals(readManifest(source))) throw new IOException("Backup manifest changed during restore.");
   // Same parent; no REPLACE_EXISTING. Never publish the manifest into the restored live library.
   Files.move(stage, target);
  } finally {
   if (Files.exists(stage, LinkOption.NOFOLLOW_LINKS)) {
    try (Stream<Path> paths = Files.walk(stage)) {
     for (Path p : paths.sorted(Comparator.reverseOrder()).toList()) Files.delete(p);
    }
   }
  }
 }

 static void verify(Path directory) throws IOException {
  verifiedManifest(checkedDirectory(directory));
 }

 private static String verifiedManifest(Path root) throws IOException {
  requireClean(root);
  String expected = readManifest(root);
  if (!expected.equals(inventory(root))) throw new IOException("Manifest does not match backup files.");
  return expected;
 }

 private static String readManifest(Path root) throws IOException {
  Path manifest = root.resolve(MANIFEST);
  check(root, manifest);
  if (!Files.isRegularFile(manifest, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Missing manifest.");
  return Files.readString(manifest, StandardCharsets.UTF_8);
 }

 private static Path checkedDirectory(Path path) throws IOException {
  if (path == null) throw new IOException("An existing directory is required.");
  Path absolute = path.toAbsolutePath().normalize();
  // Windows TEMP may use an 8.3 alias. Compare physical roots only after resolving
  // ordinary directory names; reject links/reparse points component by component.
  for (Path part = absolute; part != null; part = part.getParent()) {
   BasicFileAttributes attributes = Files.readAttributes(part, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
   if (!attributes.isDirectory() || attributes.isSymbolicLink() || attributes.isOther())
    throw new IOException("A real, non-linked directory is required.");
  }
  return absolute.toRealPath();
 }

 private static void check(Path root, Path path) throws IOException {
  BasicFileAttributes attributes = Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
  if (attributes.isSymbolicLink() || attributes.isOther()
    || (!attributes.isDirectory() && !attributes.isRegularFile())
    || !path.equals(path.toRealPath()) || !path.startsWith(root))
   throw new IOException("Linked or non-regular backup entries are unsupported.");
 }

 private static void requireClean(Path root) throws IOException {
  Path marker = root.resolve(CLEAN_MARKER);
  check(root, marker);
  if (!Files.isRegularFile(marker, LinkOption.NOFOLLOW_LINKS)
    || !CLEAN_VALUE.equals(Files.readString(marker, StandardCharsets.UTF_8)))
   throw new IOException("A confirmed clean desktop shutdown is required.");
  if (!Files.isDirectory(root.resolve("mysql/data/mysql"), LinkOption.NOFOLLOW_LINKS))
   throw new IOException("Desktop database has not been initialized.");
 }

 private static List<Path> entries(Path root) throws IOException {
  List<Path> entries = new ArrayList<>();
  for (String name : FILES) {
   Path file = root.resolve(name);
   check(root, file);
   if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Missing required desktop file.");
   entries.add(root.relativize(file));
  }
  for (String name : TREES) {
   Path start = root.resolve(name);
   check(root, start);
   if (!Files.isDirectory(start, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Missing required desktop directory.");
   Files.walkFileTree(start, new SimpleFileVisitor<>() {
    @Override public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attributes) throws IOException {
     check(root, dir); entries.add(root.relativize(dir)); return FileVisitResult.CONTINUE;
    }
    @Override public FileVisitResult visitFile(Path file, BasicFileAttributes attributes) throws IOException {
     check(root, file); entries.add(root.relativize(file)); return FileVisitResult.CONTINUE;
    }
   });
  }
  entries.sort(Comparator.comparing(OfflineBackup::portableName));
  return entries;
 }

 private static String portableName(Path path) { return path.toString().replace('\\', '/'); }
 private static String inventory(Path root) throws IOException {
  StringBuilder manifest = new StringBuilder("METUBE-OFFLINE-BACKUP-1\n");
  for (Path relative : entries(root)) {
   Path file = root.resolve(relative);
   String name = Base64.getUrlEncoder().withoutPadding().encodeToString(portableName(relative).getBytes(StandardCharsets.UTF_8));
   if (Files.isDirectory(file, LinkOption.NOFOLLOW_LINKS)) manifest.append("D ").append(name);
   else manifest.append("F ").append(digest(file)).append(' ').append(Files.size(file)).append(' ').append(name);
   manifest.append('\n');
  }
  return manifest.toString();
 }

 private static String digest(Path path) throws IOException {
  try {
   MessageDigest hash = MessageDigest.getInstance("SHA-256");
   try (var in = Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS)) {
    byte[] buffer = new byte[128 * 1024];
    for (int n; (n = in.read(buffer)) != -1;) hash.update(buffer, 0, n);
   }
   return HexFormat.of().formatHex(hash.digest());
  } catch (NoSuchAlgorithmException impossible) {
   throw new IllegalStateException(impossible);
  }
 }
}
