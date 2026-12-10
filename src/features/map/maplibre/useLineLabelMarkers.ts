"use client";

import {
  type GeoJSONSource,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { useEffect, useRef } from "react";
import {
  type FinalizedCourseFeature,
  type FinalizedLiftFeature,
  getLiftClass,
  LIFT_CLASS_LABEL_WEIGHT,
} from "@/lib/finalizedResortGeojsonShared";
import {
  COURSE_LABEL_MIN_ZOOM,
  LIFT_LABEL_MIN_ZOOM,
  LINE_LABEL_TWO_LABEL_MIN_LENGTH_PX,
} from "../constants";
import type { SelectedMapFeature } from "../types";
import {
  getFeatureStatusKind,
  getLiftDisplayCoordinates,
} from "../utils/finalizedMapData";
import { measureCanvasTextWidth } from "../utils/labelMeasure";
import type { LayoutPoint, OrientedRect } from "../utils/lineLayout";
import {
  collectLabelCandidates,
  collectLiftArrowMarks,
  getCourseLabelName,
  getLabelCollisionPadding,
  getLabelFont,
  type LabelMark,
  type LabelPlacement,
  type LabelSource,
  LINE_POINT_CLEARANCE_PX,
  placeLabelCandidates,
  shouldSkipCourseLabel,
} from "../utils/lineOverlayLayout";
import { FINALIZED_SOURCE, LIFT_STATION_MIN_ZOOM } from "./finalizedLayers";
import { getLiftFlowSpeed } from "./sources";

const SELECTED_LINE_CLEARANCE_PX = 16;

/** 選択した線を細かい矩形で覆い、名前の置き場から外す */
const getSelectedLineRects = (lines: LayoutPoint[][]): OrientedRect[] =>
  lines.flatMap(points =>
    points.slice(1).flatMap((current, index) => {
      const previous = points[index];
      if (!previous) return [];
      const length = Math.hypot(current.x - previous.x, current.y - previous.y);
      return [
        {
          cx: (previous.x + current.x) / 2,
          cy: (previous.y + current.y) / 2,
          halfWidth: length / 2 + SELECTED_LINE_CLEARANCE_PX,
          halfHeight: SELECTED_LINE_CLEARANCE_PX,
          angle:
            (Math.atan2(current.y - previous.y, current.x - previous.x) * 180) /
            Math.PI,
        },
      ];
    }),
  );

/**
 * コース名の前に添える営業状況の印。一覧の ○△× と同じ記号・色にする。
 * 地図の線は難易度・斜度の色だけなので、○ と △ の違いは名前の印で見せる。
 */
const COURSE_STATUS_MARK: Record<
  ReturnType<typeof getFeatureStatusKind>,
  LabelMark
> = {
  open: { symbol: "○", tone: "open" },
  limited: { symbol: "△", tone: "limited" },
  closed: { symbol: "×", tone: "closed" },
  unknown: { symbol: "?", tone: "unknown" },
};

/** 山形を出し始めるズーム。これより引くとリフトが短すぎて山形が線を隠す */
const LIFT_ARROW_MIN_ZOOM = 12;
/** 長いリフトに山形を並べる間隔（px） */
const LIFT_ARROW_SPACING_PX = 150;
/** 山形 1 組の線に沿った長さ（px）。アイコンの大きさ（ARROW_SIZE）に合わせて拡大で少し伸ばす */
const getLiftArrowLength = (zoom: number) =>
  Math.min(22, Math.max(16, 16 + (zoom - 13) * 1.2));

const EMPTY_POINTS = { type: "FeatureCollection", features: [] } as const;

const measureWidth = (text: string, fontSize: number) =>
  measureCanvasTextWidth(text, getLabelFont(fontSize));

type ManagedMarker = {
  marker: Marker;
  element: HTMLDivElement;
};

const createLabelElement = (
  placement: LabelPlacement,
  onSelect: (feature: SelectedMapFeature) => void,
) => {
  const element = document.createElement("div");
  element.className = [
    "finalized-line-label",
    `finalized-line-label-${placement.kind}`,
    placement.isSelected ? "is-selected" : "",
    placement.isMuted ? "is-muted" : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (placement.mark) {
    const mark = document.createElement("span");
    mark.className = `finalized-line-label-mark is-${placement.mark.tone}`;
    mark.textContent = placement.mark.symbol;
    element.append(mark, placement.name);
  } else {
    element.textContent = placement.name;
  }
  element.style.fontSize = `${placement.fontSize}px`;
  element.addEventListener("click", event => {
    event.stopPropagation();
    onSelect({ kind: placement.kind, id: placement.selectId });
  });
  return element;
};

/**
 * コース名・リフト名のラベル。
 *
 * MapLibre の Marker に載せることで、毎フレームの位置追従と地図の回転追従を
 * MapLibre 側に任せる。回転角は「線から求めた角度 − 現在の bearing」を渡し、
 * rotationAlignment: "map" で地図に貼り付ける。これで地図を回しても
 * 「標高の高い方から低い方へ」という向きが保たれる。
 */
export const useLineLabelMarkers = ({
  map,
  isReady,
  courses,
  lifts,
  selectedFeature,
  showCourseNames,
  showLiftNames,
  showCourseStatusMarks = false,
  showLiftArrows = false,
  showContextLabels = false,
  selectedLines = [],
  onSelectFeature,
}: {
  map: MapLibreMap | null;
  isReady: boolean;
  courses: FinalizedCourseFeature[];
  lifts: FinalizedLiftFeature[];
  selectedFeature: SelectedMapFeature | null;
  showCourseNames: boolean;
  showLiftNames: boolean;
  /**
   * コース名の前に営業状況の印（○・△・×・?）を添えるか。
   * 営業状況を取れているスキー場だけ true にする（取れていなければ全部 ? になるので出さない）
   */
  showCourseStatusMarks?: boolean;
  /**
   * 運行中でないリフトに、上り方向の山形（数が速さ）を置くか。
   * 名前を置いたあと、名前と重ならない所へ置く
   */
  showLiftArrows?: boolean;
  showContextLabels?: boolean;
  /** 地図側で解決済みの選択中の線。比較の薄い名前をここから避ける */
  selectedLines?: Array<FinalizedCourseFeature | FinalizedLiftFeature>;
  onSelectFeature: (feature: SelectedMapFeature) => void;
}) => {
  const markersRef = useRef<ManagedMarker[]>([]);

  useEffect(() => {
    if (!map || !isReady) return;

    const clearMarkers = () => {
      for (const managed of markersRef.current) managed.marker.remove();
      markersRef.current = [];
    };
    const setLiftArrows = (features: unknown[]) => {
      const source = map.getSource(FINALIZED_SOURCE.liftArrows) as
        | GeoJSONSource
        | undefined;
      source?.setData({
        ...EMPTY_POINTS,
        features,
      } as Parameters<GeoJSONSource["setData"]>[0]);
    };

    const render = () => {
      clearMarkers();

      const zoom = map.getZoom();
      const bearing = map.getBearing();
      const hasSelection = selectedFeature !== null;
      // 選択中は名前を出さない。名前はパネル側に出ているので、
      // 地図は選択した線そのものを見せることに集中させる。
      // コース比較だけは周りの位置関係が分かるよう、ほかの名前を薄く添える。
      const showsLabels = !hasSelection || showContextLabels;
      const isContext = hasSelection && showContextLabels;

      const project = (coordinates: number[][]): LayoutPoint[] =>
        coordinates.map(coordinate => {
          const point = map.project([coordinate[0], coordinate[1]]);
          return { x: point.x, y: point.y };
        });

      // 選択した線の上と、その両脇には名前を置かない
      const selectedIds = new Set(selectedLines.map(line => line.id));
      const placedRects: OrientedRect[] = isContext
        ? getSelectedLineRects(
            selectedLines.map(line => project(line.coordinates as number[][])),
          )
        : [];
      const placements: LabelPlacement[] = [];
      const padding = getLabelCollisionPadding(zoom);

      // 中間駅の印の上には、どの名前も置かない
      const stationPoints = new Map<string, LayoutPoint>();
      if (zoom >= LIFT_STATION_MIN_ZOOM) {
        for (const lift of lifts) {
          const midstation = lift.properties.midstation;
          if (!midstation) continue;
          const point = map.project(midstation);
          stationPoints.set(lift.id, { x: point.x, y: point.y });
          placedRects.push({
            cx: point.x,
            cy: point.y,
            // 駅の前後へずらした名前とは接しないよう、2px 内側にする
            halfWidth: LINE_POINT_CLEARANCE_PX - padding - 2,
            halfHeight: LINE_POINT_CLEARANCE_PX - padding - 2,
            angle: 0,
          });
        }
      }

      if (showsLabels && showLiftNames && zoom >= LIFT_LABEL_MIN_ZOOM) {
        const liftSources = lifts.flatMap<LabelSource>(lift => {
          if (lift.name.length === 0) return [];
          if (selectedIds.has(lift.id)) return [];
          const station = stationPoints.get(lift.id);

          return [
            {
              kind: "lift",
              sourceIds: [lift.id],
              primaryId: lift.id,
              name: lift.name,
              weight: LIFT_CLASS_LABEL_WEIGHT[getLiftClass(lift)],
              // 表示用の座標は下→上なので、名前は山頂側から始まるよう反転する
              points: project(
                getLiftDisplayCoordinates(lift) as number[][],
              ).reverse(),
              isSelected: false,
              isMuted: false,
              avoidPoints: station ? [station] : undefined,
            },
          ];
        });

        placements.push(
          ...placeLabelCandidates(
            collectLabelCandidates({
              sources: liftSources,
              zoom,
              twoLabelMinLength: LINE_LABEL_TWO_LABEL_MIN_LENGTH_PX,
              measureWidth,
            }),
            placedRects,
            padding,
          ),
        );
      }

      if (showsLabels && showCourseNames && zoom >= COURSE_LABEL_MIN_ZOOM) {
        const groups = new Map<
          string,
          { name: string; lines: FinalizedCourseFeature[] }
        >();
        for (const course of courses) {
          if (selectedIds.has(course.id)) continue;
          const name = getCourseLabelName(course.displayName);
          if (shouldSkipCourseLabel(name)) continue;

          const group = groups.get(name) ?? { name, lines: [] };
          group.lines.push(course);
          groups.set(name, group);
        }

        const courseSources = [...groups.values()].flatMap<LabelSource>(
          group => {
            // 同名のコースが複数線に分かれている場合はもっとも長い線に名前を置く
            const longest = group.lines
              .map(course => {
                const points = project(course.coordinates as number[][]);
                let length = 0;
                for (let index = 1; index < points.length; index += 1) {
                  const previous = points[index - 1];
                  const current = points[index];
                  if (!previous || !current) continue;
                  length += Math.hypot(
                    current.x - previous.x,
                    current.y - previous.y,
                  );
                }
                return { course, points, length };
              })
              .sort((a, b) => b.length - a.length)[0];
            if (!longest || longest.length <= 0) return [];

            return [
              {
                kind: "course",
                sourceIds: [longest.course.groupId],
                primaryId: longest.course.groupId,
                name: group.name,
                // 同名で線が分かれているコースは、名前を置く線の状況を出す
                mark: showCourseStatusMarks
                  ? COURSE_STATUS_MARK[
                      getFeatureStatusKind(longest.course.properties.status)
                    ]
                  : undefined,
                weight: 1,
                points: longest.points,
                isSelected: false,
                isMuted: false,
              },
            ];
          },
        );

        placements.push(
          ...placeLabelCandidates(
            collectLabelCandidates({
              sources: courseSources,
              zoom,
              twoLabelMinLength: LINE_LABEL_TWO_LABEL_MIN_LENGTH_PX,
              measureWidth,
            }),
            placedRects,
            padding,
          ),
        );
      }

      for (const placement of placements) {
        const lngLat = map.unproject([placement.x, placement.y]);
        const element = createLabelElement(placement, onSelectFeature);
        if (isContext) element.classList.add("is-context");
        const marker = new Marker({
          element,
          anchor: "center",
          rotationAlignment: "map",
          pitchAlignment: "map",
          // MapLibre は map 合わせのとき rotation から bearing を引いて描くので、
          // 画面上で出したい角度に bearing を足して地図基準の角度に直す
          rotation: placement.angle + bearing,
        })
          .setLngLat(lngLat)
          .addTo(map);
        markersRef.current.push({ marker, element });
      }

      // 止まっているリフトの山形。名前（と中間駅）を置いたあとの空いている所へ置く
      if (!showLiftArrows || zoom < LIFT_ARROW_MIN_ZOOM) {
        setLiftArrows([]);
        return;
      }
      const markLength = getLiftArrowLength(zoom);
      setLiftArrows(
        lifts.flatMap(lift => {
          if (getFeatureStatusKind(lift.properties.status) === "open") {
            return [];
          }
          return collectLiftArrowMarks({
            id: lift.id,
            // 表示用の座標は下→上。線の向きがそのまま上り方向になる
            points: project(getLiftDisplayCoordinates(lift) as number[][]),
            spacing: LIFT_ARROW_SPACING_PX,
            markLength,
            avoidRects: placedRects,
          }).map(mark => {
            const lngLat = map.unproject([mark.x, mark.y]);
            return {
              type: "Feature",
              id: mark.id,
              geometry: {
                type: "Point",
                coordinates: [lngLat.lng, lngLat.lat],
              },
              properties: {
                sourceId: lift.id,
                flowSpeed: getLiftFlowSpeed(
                  `${lift.properties.speed ?? ""} ${lift.properties.type ?? ""}`,
                ),
                // 山形は右向きに描いてある。map 合わせでは bearing が引かれるので足しておく
                rotation: mark.angle + bearing,
              },
            };
          });
        }),
      );
    };

    render();
    map.on("moveend", render);
    map.on("zoomend", render);
    return () => {
      map.off("moveend", render);
      map.off("zoomend", render);
      clearMarkers();
      setLiftArrows([]);
    };
  }, [
    courses,
    isReady,
    lifts,
    map,
    onSelectFeature,
    selectedFeature,
    showCourseNames,
    showLiftNames,
    showCourseStatusMarks,
    showLiftArrows,
    showContextLabels,
    selectedLines,
  ]);
};
