import { createHash } from "crypto";
import { md5Hex } from "../md5";

describe("md5Hex (what Drive reports as md5Checksum)", () => {
  it.each([
    ["", "d41d8cd98f00b204e9800998ecf8427e"],
    ["a", "0cc175b9c0f1b6a831c399e269772661"],
    ["abc", "900150983cd24fb0d6963f7d28e17f72"],
    ["message digest", "f96b697d7cb7938d525a2f31aaf161d0"],
    ["abcdefghijklmnopqrstuvwxyz", "c3fcd3d76192e4007dfb496cca67e13b"],
    ["12345678901234567890123456789012345678901234567890123456789012345678901234567890", "57edf4a22be3c955ac49da2e2107b67a"],
  ])("RFC 1321 vector %j", (text, hex) => {
    expect(md5Hex(text)).toBe(hex);
  });

  it("matches node's MD5 of the UTF-8 bytes, around every block boundary and for non-ASCII text", () => {
    for (let n = 0; n < 140; n++) {
      const text = "x".repeat(n);
      expect(md5Hex(text)).toBe(createHash("md5").update(text, "utf8").digest("hex"));
    }
    for (const text of ["עובד 1", '{"name":"צוות","emoji":"🍕"}', "é".repeat(70)]) {
      expect(md5Hex(text)).toBe(createHash("md5").update(text, "utf8").digest("hex"));
    }
  });
});
