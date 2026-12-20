import { Image, Platform } from "react-native";
import { photoSignature } from "./bucketAppearance";
import { chooseBucketPhoto, releasePickedBucketPhoto } from "./bucketPhotoStorage";

const MAX_BYTES = 2 * 1024 * 1024;
const INVALID = "Choose a JPG, PNG or WebP logo up to 2 MB.";

function imageType(header: Uint8Array) {
  const type = photoSignature(header);
  if (!type) throw new Error(INVALID);
  return type === "jpg" ? "image/jpeg" : "image/" + type;
}

function readBrowserFile(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => reject(new Error(INVALID));
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error(INVALID));
    reader.readAsDataURL(blob);
  });
}

// Reuse only the file chooser and temporary-file cleanup. A logo stays in
// this form's memory until the user explicitly submits it for review.
export async function pickMerchantLogo(): Promise<string | null> {
  const picked = await chooseBucketPhoto();
  if (!picked) return null;
  try {
    let uri: string;
    if (Platform.OS === "web") {
      const file = picked.file;
      if (!file || !file.size || file.size > MAX_BYTES) throw new Error(INVALID);
      const type = imageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
      uri = await readBrowserFile(file.slice(0, file.size, type));
    } else {
      const { File } = await import("expo-file-system");
      const file = new File(picked.uri);
      if (!file.size || file.size > MAX_BYTES) throw new Error(INVALID);
      const type = imageType(await file.bytes());
      uri = `data:${type};base64,${await file.base64()}`;
    }
    await new Promise<void>((resolve, reject) => {
      Image.getSize(uri, (width, height) => {
        if (width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 16_777_216)
          reject(new Error("Choose an image up to 16 megapixels and 8192 pixels per side."));
        else resolve();
      }, () => reject(new Error(INVALID)));
    });
    return uri;
  } finally {
    await releasePickedBucketPhoto(picked).catch(() => undefined);
  }
}
