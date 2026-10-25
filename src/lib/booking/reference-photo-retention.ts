import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

type ExpiredPhoto = { id: string; object_path: string };

const PHOTO_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i;

export async function cleanupBookingReferencePhotos() {
  const db = supabaseAdmin();
  const { data, error } = await db.rpc("expired_booking_reference_photos");
  if (error?.code === "PGRST202") return 0;
  if (error) throw new Error("Unable to list expired booking reference photos");
  const photos = ((data ?? []) as ExpiredPhoto[]).filter((photo) => PHOTO_PATH.test(photo.object_path));
  if (!photos.length) return 0;
  const ids = photos.map((photo) => photo.id);
  const { error: storageError } = await db.storage.from("booking-reference-photos").remove(photos.map((photo) => photo.object_path));
  if (storageError) throw new Error("Unable to remove expired booking reference photo files");
  const { error: deleteError } = await db.from("booking_reference_photos").delete().in("id", ids);
  if (deleteError) throw new Error("Unable to remove expired booking reference photo records");
  return photos.length;
}
