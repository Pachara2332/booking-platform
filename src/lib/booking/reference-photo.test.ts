import { describe, expect, it } from "vitest";
import { readReferencePhoto } from "./reference-photo";

describe("readReferencePhoto", () => {
  it("accepts a small JPEG with a JPEG signature", async () => {
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "style.jpg", { type: "image/jpeg" });
    const result = await readReferencePhoto(file);
    expect(result).toMatchObject({ ok: true });
  });

  it("rejects unsupported MIME types and content that is not JPEG", async () => {
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "style.png", { type: "image/png" });
    const mislabeled = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "style.jpg", { type: "image/jpeg" });
    expect(await readReferencePhoto(png)).toMatchObject({ ok: false });
    expect(await readReferencePhoto(mislabeled)).toMatchObject({ ok: false });
  });

  it("rejects empty and oversized files before reading their content", async () => {
    const empty = new File([], "empty.jpg", { type: "image/jpeg" });
    const large = new File([new Uint8Array(2_097_153)], "large.jpg", { type: "image/jpeg" });
    expect(await readReferencePhoto(empty)).toMatchObject({ ok: false });
    expect(await readReferencePhoto(large)).toMatchObject({ ok: false });
  });
});
