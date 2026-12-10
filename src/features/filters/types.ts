import type { LiftTicketSearchInput } from "@/features/lift-ticket/types";
import type { PassProgramId } from "@/shared/passPrograms";
import type { ResortFeatureId } from "@/shared/resortFeatures";

export type NumericFilterValue = number | null;

export type NumericFilterName =
  | "minVertical"
  | "minBaseElevation"
  | "maxBaseElevation"
  | "minTopElevation"
  | "maxTopElevation"
  | "minCourses"
  | "minLifts"
  | "minCourseDistance";

/** コース数・リフト数・滑走距離を、全コース（total）といま滑れる分（open）のどちらで比べるか */
export type ScaleBasis = "total" | "open";

export type Filters = {
  keyword: string;
  prefectures: string[];
  /** 営業しているスキー場だけにする（期間の指定があればそれ、無ければクローラーの本数） */
  operatingOnly: boolean;
  /** ナイターのあるスキー場だけにする */
  nightSkiing: boolean;
  /** 早朝営業のあるスキー場だけにする */
  earlyMorning: boolean;
  /** ナイター・早朝営業を見る日（YYYY-MM-DD）。空は「今季に1日でもある」 */
  sessionDate: string;
  yukiMagi: boolean;
  /** 選んだシーズン券・キッズパス。選んだ全部の対象スキー場に絞る */
  passPrograms: PassProgramId[];
  evCharger: boolean;
  /** 選んだ施設。選んだ全部があるスキー場に絞る */
  features: ResortFeatureId[];
  minVertical: NumericFilterValue;
  minBaseElevation: NumericFilterValue;
  maxBaseElevation: NumericFilterValue;
  minTopElevation: NumericFilterValue;
  maxTopElevation: NumericFilterValue;
  minCourses: NumericFilterValue;
  minLifts: NumericFilterValue;
  /** 総滑走距離の下限（km） */
  minCourseDistance: NumericFilterValue;
  scaleBasis: ScaleBasis;
  liftTicket: LiftTicketSearchInput;
  /** 料金の条件で計算した合計の上限（円）。料金が出ないスキー場は外す */
  maxPrice: NumericFilterValue;
};

export type RegionOption = {
  region: string;
  prefectures: string[];
};
