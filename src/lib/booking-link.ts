type BookingShare = { title: string; url: string };

export async function shareOrCopyBookingLink(
  title: string,
  url: string,
  actions: { share?: (data: BookingShare) => Promise<void>; copy: (text: string) => Promise<void> },
): Promise<"shared" | "copied" | "cancelled"> {
  if (actions.share) {
    try {
      await actions.share({ title, url });
      return "shared";
    } catch (error) {
      if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return "cancelled";
    }
  }
  await actions.copy(url);
  return "copied";
}
