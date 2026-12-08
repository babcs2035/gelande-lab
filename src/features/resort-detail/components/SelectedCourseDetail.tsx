"use client";

import { SimilarCourses } from "@/features/course-recommendations/SimilarCourses";
import type { ElevationProfileMapPoint } from "@/features/map/types";
import type { FinalizedResortMapData } from "@/lib/finalizedResortGeojsonShared";
import type { FinalizedCourseGroup } from "../types";
import {
  COURSE_STATUS_DESCRIPTION,
  createConnectedCourseElevationProfile,
  createCourseProfileBands,
  getCourseGroupMetricItems,
  getCourseGroupNotes,
  getCourseGroupPisteSymbol,
  getCourseGroupStatus,
  PISTE_STATUS_DESCRIPTION,
} from "../utils/detailMetrics";
import { getFeatureSearchWord } from "../utils/featureLinks";
import { collectFeatureMedia } from "../utils/featureMedia";
import { courseStatusSources } from "../utils/featureSources";
import { ElevationProfile } from "./ElevationProfile";
import {
  FeatureHeadline,
  FeatureMetrics,
  FeatureNotes,
} from "./FeatureHeadline";
import { FeatureMediaGallery } from "./FeatureMediaGallery";

type Props = {
  courseGroup: FinalizedCourseGroup;
  resortLabelName: string;
  /** 動画検索語の先頭に付ける正式名 */
  resortSearchWordName: string;
  sourceUrls: string[];
  resortId?: string;
  mapData?: FinalizedResortMapData | null;
  selectedElevationProfilePoint: ElevationProfileMapPoint | null;
  onSelectedElevationProfilePointChange: (
    point: ElevationProfileMapPoint | null,
  ) => void;
  /** overview は断面図以外のすべて、profile は断面図だけ */
  section: "overview" | "profile";
};

export const SelectedCourseDetail = ({
  courseGroup,
  resortLabelName,
  resortSearchWordName,
  sourceUrls,
  resortId,
  mapData,
  selectedElevationProfilePoint,
  onSelectedElevationProfilePointChange,
  section,
}: Props) => {
  const selectedCourse = courseGroup.courses[0];

  if (!selectedCourse) return null;

  const status = getCourseGroupStatus(courseGroup);
  const pisteSymbol = getCourseGroupPisteSymbol(courseGroup);

  const profilePoints = createConnectedCourseElevationProfile(
    courseGroup.courses,
  );
  const notes = getCourseGroupNotes(courseGroup);
  // 一部だけオープンしている場合の「下部のみオープン」も当日の状況として扱う
  const repeatedLabels = new Set([
    status.symbol ? COURSE_STATUS_DESCRIPTION[status.symbol] : "",
    pisteSymbol ? PISTE_STATUS_DESCRIPTION[pisteSymbol] : "",
    ...(status.symbol === "×" ? ["閉鎖中", "滑走不可", "CLOSE", "CLOSED"] : []),
  ]);
  const comments = [
    ...new Set([...(status.note ? [status.note] : []), ...notes.latest]),
  ].filter(comment => !repeatedLabels.has(comment.trim()));
  const searchWord = getFeatureSearchWord({
    searchWord: selectedCourse.properties.searchWord,
    resortSearchWordName,
    featureName: courseGroup.displayName,
  });
  const profile = (
    <ElevationProfile
      points={profilePoints}
      bands={createCourseProfileBands(courseGroup.courses)}
      activeDistance={
        selectedElevationProfilePoint?.courseGroupId === courseGroup.id
          ? selectedElevationProfilePoint.distance
          : null
      }
      onPointSelect={point =>
        onSelectedElevationProfilePointChange({
          courseGroupId: courseGroup.id,
          courseName: courseGroup.displayName,
          coordinate: point.coordinate,
          distance: point.distance,
          elevation: point.elevation,
          slope: point.slope,
        })
      }
    />
  );
  if (section === "profile")
    return profilePoints.length >= 2 ? (
      profile
    ) : (
      <p className="text-xs text-slate-500">断面図のデータがありません。</p>
    );

  return (
    <div className="flex flex-col gap-2 md:gap-3">
      <FeatureHeadline
        kind="course"
        status={{
          symbol: status.symbol,
          text: status.symbol
            ? COURSE_STATUS_DESCRIPTION[status.symbol]
            : "状況不明",
        }}
        searchWord={searchWord}
        sources={courseStatusSources(courseGroup, sourceUrls)}
        reportContext={
          resortId
            ? {
                resortId,
                targetIds: courseGroup.courses.map(course => course.id),
              }
            : undefined
        }
        postTarget={{ kind: "COURSE", id: courseGroup.id }}
        correctionTarget={{
          kind: "slope",
          // 上部・下部などに分かれたコースは、表示中のまとまりの線をすべて対象にする
          ids: courseGroup.courses.map(course => course.id),
          name: courseGroup.displayName,
        }}
      />

      <FeatureMetrics items={getCourseGroupMetricItems(courseGroup)} />

      {/* 当日の状況は数値のすぐ下、コースの紹介は斜度の近いコースの下に置く */}
      <FeatureNotes comments={comments} />

      {resortId && (
        <SimilarCourses
          resortId={resortId}
          resortName={resortLabelName}
          courseGroup={courseGroup}
          mapData={mapData}
        />
      )}

      <FeatureNotes comments={[]} descriptions={notes.description} />

      <div className="empty:hidden">
        <FeatureMediaGallery
          media={collectFeatureMedia(
            courseGroup.courses.map(course => course.properties),
          )}
          name={courseGroup.displayName}
        />
      </div>
    </div>
  );
};
