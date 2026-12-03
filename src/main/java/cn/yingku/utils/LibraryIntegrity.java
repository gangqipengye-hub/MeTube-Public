package cn.yingku.utils;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.*;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;

/** A bounded, read-only inspection. No reference names, hashes, or paths leave the report. */
public final class LibraryIntegrity {
    private LibraryIntegrity() {}

    public enum Kind {
        VIDEO("videos", "mp4|mov|webm", 1073741824L),
        COVER("covers", "jpg|jpeg|png|webp", 5L * 1024 * 1024),
        MUSIC("music", "mp3|flac|m4a|ogg|wav", 104857600L);
        final String folder;
        final long maxSize;
        final Pattern managed;
        Kind(String folder, String extensions, long maxSize) {
            this.folder = folder;
            this.maxSize = maxSize;
            // Match existing MediaStorage's managed path contract, including older UUID-shaped IDs.
            managed = Pattern.compile(folder + "/[a-f0-9-]{36}\\.(?:" + extensions + ")");
        }
        boolean accepts(String relative) {
            return relative != null && managed.matcher(relative).matches();
        }
    }

    public record Reference(Kind kind, String relative, Long expectedBytes, String expectedSha256, boolean retired) {}
    public record References(List<Reference> rows, boolean complete, boolean limitReached) {
        public References(List<Reference> rows, boolean complete) { this(rows, complete, false); }
        public References { rows = List.copyOf(rows); }
    }
    public record Limits(int maxReferences, int maxEntries, long maxHashBytes, Duration timeout) {
        public Limits {
            if (maxReferences < 1 || maxReferences > 100_000 || maxEntries < 1 || maxEntries > 100_000
                || maxHashBytes < 0 || maxHashBytes > 1024L * 1024 * 1024 || timeout == null
                || timeout.isZero() || timeout.isNegative() || timeout.compareTo(Duration.ofSeconds(30)) > 0)
                throw new IllegalArgumentException("Invalid integrity budget");
        }
        public static Limits standard(boolean deep) {
            return new Limits(12_000, 24_000, deep ? 128L * 1024 * 1024 : 0, Duration.ofSeconds(6));
        }
    }
    public enum Finding {
        INVALID_REFERENCE, INVALID_SIZE, INVALID_HASH, REFERENCE_CONFLICT,
        ACTIVE_RETIRED_CONFLICT, MISSING_ACTIVE, MISSING_RETIRED,
        UNSAFE_ENTRY, UNMANAGED_ENTRY, DIRECTORY_UNAVAILABLE, EMPTY_FILE, OVERSIZED_FILE,
        SIZE_MISMATCH, HASH_MISMATCH, CHANGED_DURING_READ, IO_UNAVAILABLE,
        UNREFERENCED_CANDIDATE
    }
    public record Report(int schemaVersion, boolean referencesComplete, boolean filesystemComplete,
                         boolean timedOut, boolean entryLimitReached, boolean referenceLimitReached,
                         boolean deepRequested, int references, int uniqueManagedReferences,
                         int sharedVideoPaths, int retiredOnlyPaths, int scannedEntries,
                         int managedFiles, long managedBytes, int hashEligible, int hashesVerified,
                         int hashesMismatched, int hashDeferred, long bytesHashed,
                         boolean orphanCandidatesAvailable, Map<Finding, Integer> findings) {
        public Report { findings = Collections.unmodifiableMap(new EnumMap<>(findings)); }
    }

    private static final Pattern HASH = Pattern.compile("[a-f0-9]{64}");
    private static final class Expected {
        final Kind kind;
        int active, retired;
        Long size;
        String hash;
        boolean conflict, invalid;
        Expected(Kind kind) { this.kind = kind; }
    }
    private static final class Run {
        final Limits limits;
        final LongSupplier clock;
        final long start;
        final EnumMap<Finding, Integer> findings = new EnumMap<>(Finding.class);
        final Map<String, Expected> expected = new TreeMap<>();
        final Set<String> seen = new HashSet<>();
        boolean refsComplete, fsComplete = true, timedOut, entryLimit, refLimit;
        int refs, shared, retiredOnly, scanned, managed, eligible, verified, mismatched, deferred;
        long bytes, hashed;
        Run(Limits limits, LongSupplier clock) {
            this.limits = limits; this.clock = clock; this.start = clock.getAsLong();
            for (Finding f : Finding.values()) findings.put(f, 0);
        }
        void add(Finding f) { findings.merge(f, 1, Integer::sum); }
        boolean expired() {
            if (timedOut || clock.getAsLong() - start >= limits.timeout.toNanos()) {
                timedOut = true;
                return true;
            }
            return false;
        }
        boolean nextEntry() {
            if (expired()) { fsComplete = false; return false; }
            if (scanned >= limits.maxEntries) { entryLimit = true; fsComplete = false; return false; }
            scanned++;
            return true;
        }
        void collect(References input) {
            refsComplete = input.complete && !input.limitReached;
            refLimit = input.limitReached;
            for (Reference row : input.rows) {
                if (expired()) { refsComplete = false; break; }
                if (refs >= limits.maxReferences) { refsComplete = false; refLimit = true; break; }
                refs++;
                if (row.kind == null || !row.kind.accepts(row.relative) || (row.retired && row.kind != Kind.VIDEO)) {
                    add(Finding.INVALID_REFERENCE); refsComplete = false; continue;
                }
                Expected item = expected.computeIfAbsent(row.relative, k -> new Expected(row.kind));
                if (row.retired) item.retired++; else item.active++;
                if (row.expectedBytes == null && row.kind != Kind.COVER || row.expectedBytes != null
                    && (row.expectedBytes <= 0 || row.expectedBytes > row.kind.maxSize)) {
                    add(Finding.INVALID_SIZE); item.invalid = true;
                } else if (row.expectedBytes != null) {
                    if (item.size != null && !item.size.equals(row.expectedBytes)) item.conflict = true;
                    else item.size = row.expectedBytes;
                }
                if (row.expectedSha256 != null) {
                    if (row.kind != Kind.VIDEO || !HASH.matcher(row.expectedSha256).matches()) {
                        add(Finding.INVALID_HASH); item.invalid = true;
                    } else if (item.hash != null && !item.hash.equals(row.expectedSha256)) item.conflict = true;
                    else item.hash = row.expectedSha256;
                } else if (row.retired) { add(Finding.INVALID_HASH); item.invalid = true; }
            }
            for (Expected item : expected.values()) {
                if (item.active > 1 && item.kind == Kind.VIDEO) shared++;
                if (item.active == 0 && item.retired > 0) retiredOnly++;
                if (item.active > 0 && item.retired > 0) add(Finding.ACTIVE_RETIRED_CONFLICT);
                if (item.active > 1 && item.kind != Kind.VIDEO || item.retired > 1) item.conflict = true;
                if (item.conflict) add(Finding.REFERENCE_CONFLICT);
            }
        }
        Report report() {
            boolean orphans = refsComplete && fsComplete && !timedOut;
            if (orphans) for (String relative : seen) if (!expected.containsKey(relative)) add(Finding.UNREFERENCED_CANDIDATE);
            return new Report(1, refsComplete, fsComplete, timedOut, entryLimit, refLimit,
                limits.maxHashBytes > 0, refs, expected.size(), shared, retiredOnly, scanned, managed,
                bytes, eligible, verified, mismatched, deferred, hashed, orphans, findings);
        }
    }
    public static Report inspect(Path mediaRoot, References references, Limits limits) {
        return inspect(mediaRoot, references, limits, System::nanoTime);
    }
    static Report inspect(Path mediaRoot, References references, Limits limits, LongSupplier clock) {
        Run run = new Run(limits, clock);
        run.collect(references);
        final Path root;
        try { root = realDirectory(mediaRoot); }
        catch (IOException | RuntimeException failure) {
            run.fsComplete = false; run.add(Finding.DIRECTORY_UNAVAILABLE); return run.report();
        }
        for (Kind kind : Kind.values()) {
            if (run.expired()) { run.fsComplete = false; break; }
            scanFolder(root, kind, run);
        }
        return run.report();
    }
    private static BasicFileAttributes attrs(Path path) throws IOException {
        return Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
    }
    private static Path realDirectory(Path path) throws IOException {
        if (path == null) throw new IOException("Missing root");
        Path absolute = path.toAbsolutePath().normalize();
        List<Path> ancestors = new ArrayList<>();
        for (Path component = absolute; component != null; component = component.getParent()) ancestors.add(component);
        Collections.reverse(ancestors);
        for (Path component : ancestors) {
            BasicFileAttributes a = attrs(component);
            if (!a.isDirectory() || a.isSymbolicLink() || a.isOther()
                || !component.toRealPath(LinkOption.NOFOLLOW_LINKS).equals(component.toRealPath()))
                throw new IOException("Unsafe directory");
        }
        return absolute.toRealPath();
    }
    private static void scanFolder(Path root, Kind kind, Run run) {
        Path folder = root.resolve(kind.folder);
        Set<String> present = new HashSet<>();
        boolean complete = true;
        try {
            if (!realDirectory(folder).equals(folder)) throw new IOException("Directory changed");
            try (DirectoryStream<Path> children = Files.newDirectoryStream(folder)) {
                for (Path entry : children) {
                    if (!run.nextEntry()) { complete = false; break; }
                    String relative = kind.folder + "/" + entry.getFileName();
                    present.add(relative);
                    inspectEntry(folder, entry, relative, kind, run);
                }
            }
        } catch (IOException | RuntimeException failure) {
            complete = false; run.add(Finding.DIRECTORY_UNAVAILABLE);
        }
        if (!complete) { run.fsComplete = false; return; }
        for (Map.Entry<String, Expected> ref : run.expected.entrySet()) {
            if (ref.getValue().kind != kind || present.contains(ref.getKey())) continue;
            run.add(ref.getValue().active > 0 ? Finding.MISSING_ACTIVE : Finding.MISSING_RETIRED);
        }
    }
    private static void inspectEntry(Path folder, Path entry, String relative, Kind kind, Run run) {
        BasicFileAttributes before;
        try {
            before = attrs(entry);
            if (!before.isRegularFile() || before.isSymbolicLink() || before.isOther()
                || !entry.getParent().equals(folder) || !entry.toRealPath().equals(entry)) {
                run.add(Finding.UNSAFE_ENTRY); return;
            }
        } catch (IOException | RuntimeException error) {
            run.add(Finding.IO_UNAVAILABLE); run.fsComplete = false; return;
        }
        if (!kind.accepts(relative)) { run.add(Finding.UNMANAGED_ENTRY); return; }
        run.seen.add(relative); run.managed++;
        // JSON consumers use IEEE-754 safe integers; an extreme aggregate is partial, not negative.
        if (before.size() > 9007199254740991L - run.bytes) { run.fsComplete = false; run.bytes = 9007199254740991L; }
        else run.bytes += before.size();
        Expected item = run.expected.get(relative);
        if (before.size() == 0) run.add(Finding.EMPTY_FILE);
        if (before.size() > kind.maxSize) run.add(Finding.OVERSIZED_FILE);
        if (item == null) return;
        if (item.size != null && before.size() != item.size) run.add(Finding.SIZE_MISMATCH);
        if (item.hash == null || item.invalid || item.conflict) return;
        run.eligible++;
        if (before.size() <= 0 || before.size() > kind.maxSize || item.size == null || before.size() != item.size
            || before.size() > run.limits.maxHashBytes - run.hashed || run.expired()) {
            run.deferred++; return;
        }
        try {
            String actual = digest(folder, entry, before, run);
            if (actual == null) { run.deferred++; return; }
            if (actual.equals(item.hash)) run.verified++;
            else { run.mismatched++; run.add(Finding.HASH_MISMATCH); }
        } catch (IOException | RuntimeException failure) {
            run.deferred++; run.add(Finding.IO_UNAVAILABLE);
        }
    }
    private static String digest(Path folder, Path path, BasicFileAttributes before, Run run) throws IOException {
        if (!realDirectory(folder).equals(folder)) throw new IOException("Directory changed");
        MessageDigest hash;
        try { hash = MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
        long total = 0;
        try (var in = Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS)) {
            byte[] buffer = new byte[64 * 1024];
            while (total < before.size()) {
                if (run.expired()) return null;
                int requested = (int)Math.min(buffer.length, before.size() - total);
                int n = in.read(buffer, 0, requested);
                if (n < 0) break;
                if (n == 0) throw new IOException("Non-progressing read");
                total += n; run.hashed += n; hash.update(buffer, 0, n);
            }
        }
        BasicFileAttributes after = attrs(path);
        if (total != before.size() || !after.isRegularFile() || !Objects.equals(before.fileKey(), after.fileKey())
            || after.size() != before.size() || !after.lastModifiedTime().equals(before.lastModifiedTime())
            || !path.toRealPath().equals(path)) {
            run.add(Finding.CHANGED_DURING_READ); return null;
        }
        return HexFormat.of().formatHex(hash.digest());
    }
}
