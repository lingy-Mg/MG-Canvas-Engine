package app.mgcanvas.desktop;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Arrays;

public final class GuardedBoardWriteTest {
  private static final class Provider implements GuardedBoardWrite.Target {
    byte[] disk;
    int writes;
    boolean truncate, interrupt;
    Provider(byte[] disk) { this.disk = disk.clone(); }
    public long size() { return disk.length; }
    public int read(long offset, byte[] bytes, int start, int count) {
      if (offset >= disk.length) return 0;
      int read = Math.min(count, 83);
      System.arraycopy(disk, (int)offset, bytes, start, read);
      if (truncate) disk = new byte[169];
      return read;
    }
    public int write(long offset, byte[] bytes) {
      writes++;
      int length = interrupt ? bytes.length / 2 : bytes.length;
      disk = Arrays.copyOf(disk, (int)offset + length);
      System.arraycopy(bytes, 0, disk, (int)offset, length);
      return length;
    }
  }

  public static void main(String[] args) throws Exception {
    File backup = new File(args[0], "before"), staged = new File(args[0], "next");
    byte[] baseline = Files.readAllBytes(backup.toPath());
    GuardedBoardWrite patch = GuardedBoardWrite.plan(backup, staged);
    assert patch != null;
    Provider normal = new Provider(baseline);
    assert patch.apply(normal) && normal.writes == 1 && normal.disk.length == baseline.length;
    assert Arrays.equals(MessageDigest.getInstance("SHA-256").digest(normal.disk), patch.digest);
    Files.write(new File(args[0], "result").toPath(), normal.disk);
    Provider peer = new Provider(baseline);
    peer.disk[peer.disk.length - 8] ^= 1;
    assert !patch.apply(peer) && peer.writes == 0;
    Provider interrupted = new Provider(baseline);
    interrupted.interrupt = true;
    try {
      patch.apply(interrupted);
      throw new AssertionError("Short write accepted");
    } catch (IOException expected) {
      assert interrupted.writes == 1 && Arrays.equals(Files.readAllBytes(backup.toPath()), baseline);
    }
    // Same prefix as a large uncompressed attachment, with one changed tail.
    byte[] large = new byte[32 * 1024 * 1024 + 802];
    Files.write(backup.toPath(), large);
    Arrays.fill(large, large.length - 802, large.length, (byte)1);
    Files.write(staged.toPath(), large);
    GuardedBoardWrite big = GuardedBoardWrite.plan(backup, staged);
    assert big != null;
    Provider changing = new Provider(Files.readAllBytes(backup.toPath()));
    changing.truncate = true;
    assert !big.apply(changing) && changing.writes == 0 && changing.disk.length == 169;
    Provider competing = new Provider(Files.readAllBytes(backup.toPath()));
    competing.disk[large.length - 802] = 2;
    assert !big.apply(competing) && competing.writes == 0;
    large[30] = 1;
    Files.write(staged.toPath(), large);
    assert GuardedBoardWrite.plan(backup, staged) == null;
  }
}
