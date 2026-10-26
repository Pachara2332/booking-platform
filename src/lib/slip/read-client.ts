"use client";

import { parseSlipClaim, type SlipClaim } from "./claim";

export async function readSlipClaim(file: File, onProgress?: (value: string) => void): Promise<SlipClaim> {
  const url = URL.createObjectURL(file);
  let qrText = "";
  try {
    const { BrowserMultiFormatReader } = await import("@zxing/browser");
    qrText = (await new BrowserMultiFormatReader().decodeFromImageUrl(url)).getText();
  } catch {
    qrText = "";
  } finally {
    URL.revokeObjectURL(url);
  }

  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng+tha", undefined, {
    logger: (event) => {
      if (event.status === "recognizing text") onProgress?.("กำลังอ่านข้อความบนสลิป…");
      else if (event.status === "loading language traineddata") onProgress?.("กำลังเตรียมตัวอ่านภาษาไทย…");
    },
  });
  try {
    const { data } = await worker.recognize(file);
    return parseSlipClaim(qrText, data.text);
  } finally {
    await worker.terminate();
  }
}
