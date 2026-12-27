package app.mgcanvas.desktop;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

/** A single bounded replacement of a ZIP tail. No truncate, streaming overwrite or short-write retry. */
final class GuardedBoardWrite {
  static final int LIMIT = 128 * 1024;
  private final long offset;
  private final byte[] before;
  private final byte[] after;
  final byte[] digest;

  interface Target {
    long size() throws IOException;
    int read(long offset, byte[] bytes, int start, int count) throws IOException;
    int write(long offset, byte[] bytes) throws IOException;
  }

  private GuardedBoardWrite(long offset, byte[] before, byte[] after, byte[] digest) {
    this.offset = offset;
    this.before = before;
    this.after = after;
    this.digest = digest;
  }

  // A shorter archive would otherwise require a second, destructive truncate.
  // Use a standard entry comment on the final central-directory record, leaving
  // member contents, offsets, CRCs and the global thumbnail comment untouched.
  private static boolean padDirectory(byte[] tail, int length, long offset) {
    int padding = tail.length - length;
    if (padding == 0) return true;
    int end = length - 22;
    ByteBuffer zip = ByteBuffer.wrap(tail).order(ByteOrder.LITTLE_ENDIAN);
    if (padding > 65535 || end < 46 || zip.getInt(end) != 0x06054b50 ||
        zip.getShort(end + 20) != 0 || zip.getInt(end + 16) < offset) return false;
    int start = (int)(zip.getInt(end + 16) - offset);
    if (start > end - 46 || zip.getInt(end + 12) != end - start) return false;
    int entry = start;
    while (true) {
      if (entry > end - 46 || zip.getInt(entry) != 0x02014b50) return false;
      int comment = zip.getChar(entry + 32);
      int next = entry + 46 + zip.getChar(entry + 28) + zip.getChar(entry + 30) + comment;
      if (next == end) {
        if (comment + padding > 65535) return false;
        zip.putChar(entry + 32, (char)(comment + padding));
        zip.putInt(end + 12, end - start + padding);
        System.arraycopy(tail, end, tail, end + padding, 22);
        Arrays.fill(tail, end, end + padding, (byte)' ');
        return true;
      }
      entry = next;
    }
  }

  // Return null if the change would require an unbounded rewrite. Large
  // unchanged assets at the front of an archive never pass through write().
  static GuardedBoardWrite plan(File baseline, File staged) throws IOException, NoSuchAlgorithmException {
    try (RandomAccessFile old = new RandomAccessFile(baseline, "r");
         RandomAccessFile next = new RandomAccessFile(staged, "r")) {
      long size = Math.max(old.length(), next.length());
      long start = Math.max(0, size - LIMIT);
      if (start > Math.min(old.length(), next.length())) return null;
      MessageDigest hash = MessageDigest.getInstance("SHA-256");
      byte[] a = new byte[65536], b = new byte[65536];
      for (long pos = 0; pos < start; ) {
        int count = (int)Math.min(start - pos, a.length);
        old.readFully(a, 0, count);
        next.readFully(b, 0, count);
        if (!Arrays.equals(a, b)) return null;
        hash.update(b, 0, count);
        pos += count;
      }
      byte[] before = new byte[(int)(old.length() - start)], after = new byte[(int)(size - start)];
      old.readFully(before);
      int length = (int)(next.length() - start);
      next.readFully(after, 0, length);
      if (!padDirectory(after, length, start)) return null;
      hash.update(after);
      int common = 0;
      while (common < before.length && before[common] == after[common]) common++;
      return new GuardedBoardWrite(start + common, Arrays.copyOfRange(before, common, before.length),
          Arrays.copyOfRange(after, common, after.length), hash.digest());
    }
  }

  // Called under a file lock after checking the whole writable descriptor.
  // false means no bytes written. Any exception means keep the backup.
  boolean apply(Target file) throws IOException {
    long expected = offset + before.length;
    if (file.size() != expected) return false;
    byte[] current = new byte[before.length];
    for (int pos = 0; pos < current.length; ) {
      int read = file.read(offset + pos, current, pos, current.length - pos);
      if (read <= 0) return false;
      pos += read;
    }
    if (!Arrays.equals(current, before) || file.size() != expected) return false;
    if (after.length != 0 && file.write(offset, after) != after.length) throw new IOException("Short write");
    return true;
  }
}
