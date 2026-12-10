/** 写真の端末内メタデータ取得と，送る前の縮小・HEIC 変換を投稿フォームから分ける． */
import { prepareCommunityPhoto } from "./actions";
import { readPhotoMetadata } from "./photoGps";

type PreparedPhoto = {
  file: File;
  takenAt: { observedOn: string; observedTime: string | null } | null;
  gps: [number, number] | null;
};

/** 送信できる1枚の上限（サーバーの受け口と同じ） */
export const MAX_UPLOAD_PHOTO_BYTES = 8 * 1024 * 1024;
/** 端末で縮める前の元の写真の上限。これより大きいと端末のメモリを圧迫する */
export const MAX_SOURCE_PHOTO_BYTES = 40 * 1024 * 1024;
/** 長辺の上限。サーバーが保存するときの大きさと同じ */
const MAX_EDGE = 2048;
/** これより小さく，長辺も収まっている写真は縮めずにそのまま送る */
const KEEP_BYTES = 1.5 * 1024 * 1024;

const isHeic = (file: File) =>
  /^image\/hei[cf]/i.test(file.type) || /\.(?:heic|heif)$/i.test(file.name);

/**
 * 送る前に端末で長辺 2048px の JPEG へ縮める．ゲレンデの電波でも 9 枚を送れる
 * 大きさにし，下書きの保存も軽くする．このブラウザで開けない形式は null を返す．
 */
async function shrinkPhoto(file: File): Promise<File | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    if (
      scale === 1 &&
      file.size <= KEEP_BYTES &&
      /^image\/(?:jpeg|webp|png)$/i.test(file.type)
    )
      return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    // 透過のある画像を JPEG にしても黒くならないよう白で塗る
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob?.size) return null;
    const name = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${name}.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } finally {
    bitmap.close();
  }
}

/** EXIF は変換前に端末内で取得し，フォームが採用を判断するまで URL を生成しない． */
export async function prepareComposerPhoto(
  original: File,
): Promise<PreparedPhoto> {
  if (original.size > MAX_SOURCE_PHOTO_BYTES)
    throw new Error("写真は1枚40MB以下にしてください。");
  const metadata = await readPhotoMetadata(original);
  const takenAt = metadata.observedOn
    ? { observedOn: metadata.observedOn, observedTime: metadata.observedTime }
    : null;
  const gps: [number, number] | null = metadata.gps
    ? [metadata.gps.longitude, metadata.gps.latitude]
    : null;
  const shrunk = await shrinkPhoto(original);
  if (shrunk) return { file: shrunk, takenAt, gps };
  if (original.size > MAX_UPLOAD_PHOTO_BYTES)
    throw new Error(
      "この写真は端末で縮められませんでした。8MB以下の写真を選んでください。",
    );
  // このブラウザで開けない HEIC は，サーバーで表示できる形式に変える
  if (!isHeic(original)) return { file: original, takenAt, gps };

  const form = new FormData();
  form.append("photo", original);
  const result = await prepareCommunityPhoto(form);
  if (!result.ok) throw new Error(result.error);
  const bytes = Uint8Array.from(atob(result.data.base64), character =>
    character.charCodeAt(0),
  );
  const name = original.name.replace(/\.(?:heic|heif)$/i, "") || "photo";
  return {
    file: new File([bytes], `${name}.webp`, { type: "image/webp" }),
    takenAt,
    gps,
  };
}
