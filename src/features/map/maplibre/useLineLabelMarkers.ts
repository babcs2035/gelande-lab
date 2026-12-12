"use client";

import {
  type GeoJSONSource,
  type Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import { useEffect, useMemo, useRef } from "react";
import {
  type FinalizedCourseFeature,
  type FinalizedLiftFeature,
  getLiftClass,
  LIFT_CLASS_LABEL_WEIGHT,
} from "@/lib/finalizedResortGeojsonShared";
import {
  COURSE_LABEL_MIN_ZOOM,
  COURSE_MARK_ONLY_MIN_ZOOM,
  LIFT_LABEL_MIN_ZOOM,
  LINE_LABEL_TWO_LABEL_MIN_LENGTH_PX,
} from "../constants";
import type { SelectedMapFeature } from "../types";
import {
  buildCourseLabelPlans,
  type CourseStatusKind,
} from "../utils/courseMarkPlan";
import {
  getFeatureStatusKind,
  getLiftDisplayCoordinates,
} from "../utils/finalizedMapData";
import { measureCanvasTextWidth } from "../utils/labelMeasure";
import type { LayoutPoint, OrientedRect } from "../utils/lineLayout";
import {
  collectLabelCandidates,
  collectLiftArrowMarks,
  getLabelCollisionPadding,
  getLabelFont,
  type LabelMark,
  type LabelPlacement,
  type LabelSource,
  LINE_POINT_CLEARANCE_PX,
  MAP_LABEL_FONT_SIZE,
  type MarkOnlyTarget,
  placeLabelCandidates,
  placeMarkOnlyLabels,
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
 * コース名の前に添える営業状況の印。一覧の ○△× と同じ記号にする。
 * 地図の線は難易度・斜度の色だけなので、○ と △ の違いは名前の印で見せる。
 * 不明は何も付けない。
 */
const COURSE_STATUS_MARK: Record<
  Exclude<CourseStatusKind, "unknown">,
  LabelMark
> = {
  open: { symbol: "○", tone: "open" },
  limited: { symbol: "△", tone: "limited" },
  closed: { symbol: "×", tone: "closed" },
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

/**
 * 画面でのコース名・リフト名の文字の大きさ。端末の文字サイズ設定で変わる
 * --map-label-font-size（globals.css）を、測る要素を一瞬置いて読む
 */
const readMapLabelFontSize = () => {
  const probe = document.createElement("span");
  probe.style.cssText =
    "position:absolute;visibility:hidden;font-size:var(--map-label-font-size)";
  document.body.append(probe);
  const size = Number.parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return Number.isFinite(size) && size > 0 ? size : MAP_LABEL_FONT_SIZE;
};

type ManagedMarker = {
  marker: Marker;
  element: HTMLDivElement;
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** 印の形（24 四方）。一覧の StatusMark（lucide の Circle・Triangle・X）と同じ形 */
const MARK_SHAPES: Record<LabelMark["tone"], string[]> = {
  open: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"],
  limited: ["M12 3.5 21.5 20h-19z"],
  closed: ["M18 6 6 18", "M6 6l12 12"],
  unknown: ["M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3", "M12 17.5h.01"],
};

const MARK_LABELS: Record<LabelMark["tone"], string> = {
  open: "全面滑走可",
  limited: "一部滑走可",
  closed: "クローズ",
  unknown: "状況不明",
};

const createMarkElement = (mark: LabelMark) => {
  const element = document.createElement("span");
  element.className = `finalized-line-label-mark is-${mark.tone}`;
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", MARK_LABELS[mark.tone]);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of MARK_SHAPES[mark.tone]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  element.append(svg);
  return element;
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
    placement.mark ? "has-mark" : "",
    placement.name.length === 0 ? "is-mark-only" : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (placement.mark) {
    const mark = createMarkElement(placement.mark);
    // 名前は線に沿って傾くが、△・× は画面の上向きのまま見せる
    if (placement.angle !== 0) {
      mark.style.transform = `rotate(${-placement.angle}deg)`;
    }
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
  // 名前・印を置く線と印の置き場所の順位は、データが変わったときだけ計算する
  const courseLabelPlans = useMemo(
    () =>
      buildCourseLabelPlans({
        courses,
        lifts: lifts.map(lift => ({
          id: lift.id,
          coordinates: getLiftDisplayCoordinates(lift) as number[][],
        })),
        getStatus: course => getFeatureStatusKind(course.properties.status),
      }),
    [courses, lifts],
  );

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
      const labelFontSize = readMapLabelFontSize();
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
              labelFontSize,
            }),
            placedRects,
            padding,
          ),
        );
      }

      const showsCourseNamesNow = zoom >= COURSE_LABEL_MIN_ZOOM;
      const showsMarkOnly =
        showCourseStatusMarks && zoom >= COURSE_MARK_ONLY_MIN_ZOOM;
      if (
        showsLabels &&
        showCourseNames &&
        (showsCourseNamesNow || showsMarkOnly)
      ) {
        const visiblePlans = courseLabelPlans.filter(
          plan => !plan.featureIds.some(id => selectedIds.has(id)),
        );
        const courseSources = visiblePlans.flatMap<LabelSource>(plan => {
          const points = project(plan.nameCoordinates);
          if (points.length < 2) return [];
          return [
            {
              kind: "course",
              sourceIds: [plan.primaryId],
              primaryId: plan.primaryId,
              name: plan.name,
              // 区間ごとに状況が違うコースは、名前には印を添えず区間ごとの印で見せる
              mark:
                showCourseStatusMarks && plan.uniformStatus
                  ? COURSE_STATUS_MARK[plan.uniformStatus]
                  : undefined,
              weight: 1,
              points,
              isSelected: false,
              isMuted: false,
            },
          ];
        });

        const coursePlacements = showsCourseNamesNow
          ? placeLabelCandidates(
              collectLabelCandidates({
                sources: courseSources,
                zoom,
                twoLabelMinLength: LINE_LABEL_TWO_LABEL_MIN_LENGTH_PX,
                measureWidth,
                labelFontSize,
              }),
              placedRects,
              padding,
            )
          : [];
        placements.push(...coursePlacements);

        // 名前に印が付かなかったコースには、印だけを置く（重なっても全部置く）。
        // 不明は印を付けない
        if (showsMarkOnly) {
          const namedCourseIds = new Set(
            coursePlacements.map(placement => placement.selectId),
          );
          const targets = visiblePlans.flatMap<MarkOnlyTarget>(plan =>
            plan.uniformStatus && namedCourseIds.has(plan.primaryId)
              ? []
              : plan.runs.map(run => ({
                  id: run.id,
                  kind: "course",
                  primaryId: plan.primaryId,
                  mark: COURSE_STATUS_MARK[run.status],
                  points: project(run.coordinates),
                  lengthM: run.lengthM,
                  positions: run.positions,
                })),
          );
          placements.push(
            ...placeMarkOnlyLabels({
              targets,
              zoom,
              placedRects,
              padding,
              labelFontSize,
            }),
          );
        }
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
    courseLabelPlans,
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
