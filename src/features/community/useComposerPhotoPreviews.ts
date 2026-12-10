// 投稿下書きの写真ファイルと端末内プレビュー URL の寿命を管理する．
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** key は，その写真を付ける項目の clientKey */
export type PhotoPreview = { key: string; file: File; url: string };

/** 写真の採用が確定した時点で URL を生成し，差し替え・削除・終了時に解放する． */
export function useComposerPhotoPreviews() {
  const [newPhotos, setNewPhotos] = useState<PhotoPreview[]>([]);
  const newPhotosRef = useRef<PhotoPreview[]>([]);
  const commit = useCallback((previews: PhotoPreview[]) => {
    newPhotosRef.current = previews;
    setNewPhotos(previews);
  }, []);

  /** 全部を入れ替える（下書きの復元・やり直し） */
  const replaceNewPhotos = useCallback(
    (photos: readonly { key: string; file: File }[]): void => {
      const previews: PhotoPreview[] = [];
      try {
        for (const { key, file } of photos)
          previews.push({ key, file, url: URL.createObjectURL(file) });
      } catch (error) {
        for (const preview of previews) URL.revokeObjectURL(preview.url);
        throw error;
      }
      for (const photo of newPhotosRef.current) URL.revokeObjectURL(photo.url);
      commit(previews);
    },
    [commit],
  );

  /** その項目の写真を付ける．すでにあれば差し替える */
  const setNewPhoto = useCallback(
    (key: string, file: File): void => {
      const preview = { key, file, url: URL.createObjectURL(file) };
      const previous = newPhotosRef.current.find(photo => photo.key === key);
      if (previous) URL.revokeObjectURL(previous.url);
      commit([
        ...newPhotosRef.current.filter(photo => photo.key !== key),
        preview,
      ]);
    },
    [commit],
  );

  const removeNewPhotos = useCallback(
    (keys: readonly string[]): void => {
      const removed = newPhotosRef.current.filter(photo =>
        keys.includes(photo.key),
      );
      if (!removed.length) return;
      for (const photo of removed) URL.revokeObjectURL(photo.url);
      commit(newPhotosRef.current.filter(photo => !keys.includes(photo.key)));
    },
    [commit],
  );

  const readNewPhotos = useCallback(
    (): PhotoPreview[] => newPhotosRef.current,
    [],
  );

  useEffect(
    () => () => {
      for (const photo of newPhotosRef.current) URL.revokeObjectURL(photo.url);
    },
    [],
  );

  return {
    newPhotos,
    readNewPhotos,
    replaceNewPhotos,
    setNewPhoto,
    removeNewPhotos,
  };
}
