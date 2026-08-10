"use client";

import * as React from "react";

import { Input, TextButton } from "@/components/ui";
import { GUEST_LOGO_MAX_BYTES, guestLogoSchema } from "@/lib/landing/draft";

/**
 * The guest's logo, downscaled in the browser before anything looks at its size.
 *
 * The order matters and is the whole point of this component: **re-encode
 * first, check the cap second**. The logo a sole trader has to hand is a photo
 * from their phone — four megapixels, four megabytes — and a naive
 * `file.size > GUEST_LOGO_MAX_BYTES` would reject it outright when the thing
 * that actually goes into the draft, 512px on the long edge, comfortably fits.
 * The rejection path is therefore reserved for images that are still too large
 * *after* we have done everything we can to shrink them.
 *
 * `guestLogoSchema` is the final word either way, because the claim action and
 * the preview route validate the same schema server-side. Nothing here is a
 * security check; it is the courtesy that stops a doomed upload from making a
 * round trip.
 */

/** Longest edge of the stored logo. Comfortably above any sheet's logo box. */
const MAX_EDGE_PX = 512;

/** Quality for the JPEG fallback. High enough that a wordmark stays crisp. */
const JPEG_QUALITY = 0.85;

export interface LogoUploadProps {
  value: string | null;
  onChange: (logo: string | null) => void;
}

export function LogoUpload({ value, onChange }: LogoUploadProps) {
  const [error, setError] = React.useState<string | undefined>(undefined);
  const [working, setWorking] = React.useState(false);

  const accept = async (file: File) => {
    setError(undefined);
    setWorking(true);
    try {
      onChange(await downscaleToDataUrl(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That image could not be read.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="flex flex-col gap-sm">
      <Input
        type="file"
        label="Logo"
        accept="image/png,image/jpeg,image/webp"
        error={error}
        hint={working ? "Resizing…" : "PNG, JPEG or WebP. It is resized in your browser and never leaves it until you claim the invoice."}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clearing the control lets the same file be picked again after a
          // rejection — otherwise `change` never fires a second time.
          event.target.value = "";
          if (file) void accept(file);
        }}
      />

      {value ? (
        <div className="flex items-center gap-sm">
          {/* eslint-disable-next-line @next/next/no-img-element -- a client-side data: URI, nothing for the image optimiser to do */}
          <img
            src={value}
            alt="Your logo, as it will appear on the invoice"
            className="h-[44px] w-auto max-w-[160px] rounded-sm border border-hairline object-contain"
          />
          <TextButton className="text-caption" onClick={() => onChange(null)}>
            Remove logo
          </TextButton>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Decode, downscale, re-encode, then validate.
 *
 * A JPEG source stays JPEG — re-encoding a photograph as PNG makes it several
 * times larger, which is exactly the trap this function exists to avoid.
 * Everything else becomes PNG so a logo with a transparent background keeps it,
 * and only falls back to JPEG if that PNG is still over the cap.
 */
async function downscaleToDataUrl(file: File): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("That file could not be read as an image. Try a PNG, JPEG or WebP.");
  }

  const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));

  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot resize images. Try another one.");

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let dataUrl =
    file.type === "image/jpeg"
      ? canvas.toDataURL("image/jpeg", JPEG_QUALITY)
      : canvas.toDataURL("image/png");

  if (dataUrl.length > GUEST_LOGO_MAX_BYTES) {
    dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  }

  const parsed = guestLogoSchema.safeParse(dataUrl);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "That image cannot be used on the invoice.",
    );
  }

  return parsed.data;
}
