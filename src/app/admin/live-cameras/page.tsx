import type { Metadata } from "next";
import { LiveCamerasAdminClient } from "@/features/live-cameras/LiveCamerasAdminClient";
import { getResortSearchName } from "@/lib/resortAliases";
import { readAdminSkiResorts } from "@/lib/skiResortData";
import { requireAdminPage } from "@/server/edit-requests/authPages";
import { findAllLiveCameras } from "@/server/live-cameras/client";
import { isMergedSource } from "@/server/ski-resorts/adminContract";
import { getSkiResortsForMap } from "@/server/ski-resorts/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "ライブカメラ | 管理画面" };

export default async function LiveCamerasAdminPage() {
  // 保存は申請を通さず直接書くので、管理者だけが開ける
  await requireAdminPage();
  const [resorts, cameras, mapResorts] = await Promise.all([
    readAdminSkiResorts(),
    findAllLiveCameras(),
    getSkiResortsForMap(),
  ]);
  const mapResortById = new Map(mapResorts.map(resort => [resort.id, resort]));
  const resortIdsWithCameras = new Set(cameras.map(camera => camera.resortId));
  return (
    <LiveCamerasAdminClient
      resorts={resorts
        // 結合元は、結合前に集めたカメラが残っているものだけ出す（地図は結合先のもの）
        .filter(
          resort =>
            !isMergedSource(resort) || resortIdsWithCameras.has(resort.id),
        )
        .map(resort => ({
          id: resort.id,
          name: resort.nameJa,
          prefecture: resort.prefecture,
          isActive: resort.isActive,
          searchName: getResortSearchName(
            resort.id,
            resort.nameJa,
            resort.shortName,
          ),
          latitude: resort.latitude,
          longitude: resort.longitude,
          // 地図にコース・リフトを描くための一覧用データ（公開中のスキー場だけにある）
          mapResort:
            mapResortById.get(resort.mergedIntoId ?? resort.id) ?? null,
        }))}
      initialCameras={cameras}
      googleMapsApiKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? null}
    />
  );
}
