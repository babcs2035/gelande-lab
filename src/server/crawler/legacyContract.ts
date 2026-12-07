// 旧来クローラーが専用ホストから送る，モデル別の保存入力を定義する．
import { z } from "zod";

const timestampSchema = z.iso.datetime({ offset: true });
const resortIdSchema = z.string().min(1).max(200);
const nullableInteger = z.number().int().nullable();
const nullableText = z.string().max(20_000).nullable();
const jsonNumber = z.number().finite().nullable();

const skiArea = z.strictObject({
  id: resortIdSchema,
  data: z.strictObject({
    nameJa: z.string().min(1).max(300),
    nameEn: z.string().min(1).max(300),
    prefecture: z.string().max(200),
    town: z.string().max(200),
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    topElevation: z.number().int(),
    baseElevation: z.number().int(),
    verticalDrop: z.number().int(),
    numberOfCourses: z.number().int().nonnegative(),
    longestCourse: z.number().int().nonnegative(),
    steepestSlope: nullableInteger,
    beginnersCoursesPercent: z.number().int(),
    intermediateCoursesPercent: z.number().int(),
    advancedCoursesPercent: z.number().int(),
    courseImages: z.array(z.string().url()).max(10),
    numberOfLifts: z.number().int().nonnegative(),
    ropeways: z.number().int().nonnegative(),
    gondolas: z.number().int().nonnegative(),
    quadLifts: z.number().int().nonnegative(),
    tripleLifts: z.number().int().nonnegative(),
    pairLifts: z.number().int().nonnegative(),
    singleLifts: z.number().int().nonnegative(),
    otherLifts: z.number().int().nonnegative(),
    weekdayOpen: nullableText,
    weekdayClose: nullableText,
    weekendOpen: nullableText,
    weekendClose: nullableText,
    timesComment: nullableText,
    website: z.string().max(2_000).nullable(),
    skiersPercent: nullableInteger,
    snowboardersPercent: nullableInteger,
    sources: z.array(z.string().url()).max(100),
  }),
  tickets: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(500),
        priceAdult: nullableInteger,
        priceChild: nullableInteger,
        priceOlderChild: nullableInteger,
        priceSenior: nullableInteger,
      }),
    )
    .max(500),
});

const gelende = z.strictObject({
  id: resortIdSchema,
  source: z.string().url(),
  data: z.strictObject({
    descriptionShort: nullableText,
    descriptionLong: nullableText,
    outlineImages: z.array(z.string().max(2_000)).max(50),
    condition: nullableText,
    status: nullableText,
    review: z.number().finite().nullable(),
    typeNotPressed: nullableInteger.optional(),
    typePressed: nullableInteger.optional(),
    typeBump: nullableInteger.optional(),
    angleMax: nullableInteger.optional(),
    angleAvg: nullableInteger.optional(),
    liftCapacity: nullableInteger.optional(),
  }),
  courses: z
    .array(
      z.strictObject({
        name: z.string().max(500),
        snowboard: nullableText,
        difficulty: nullableText,
        note: nullableText,
      }),
    )
    .nullable(),
  lifts: z
    .array(
      z.strictObject({
        name: z.string().max(500),
        type: nullableText,
        distance: nullableInteger,
        hood: nullableText,
      }),
    )
    .nullable(),
});

const hindcastMetric = z
  .union([jsonNumber, z.array(jsonNumber).max(200)])
  .optional();
const forecastRegion = z.strictObject({
  conditions: z.strictObject({
    bluebirdPowder: hindcastMetric,
    powder: hindcastMetric,
    bluebird: hindcastMetric,
  }),
  snowfalls: z.strictObject({
    snowfall: hindcastMetric,
    significantSnowfall: hindcastMetric,
    significantRainfall: hindcastMetric,
  }),
  temperatures: z.strictObject({
    all: z.strictObject({
      min: hindcastMetric,
      max: hindcastMetric,
    }),
  }),
});
const weatherLevel = z.strictObject({
  winds: z
    .array(
      z.strictObject({
        speed: z.number().finite(),
        direction: z.string().max(200),
      }),
    )
    .max(100),
  snows: z.array(z.number().finite()).max(100),
  temperatures: z.array(z.number().finite()).max(100),
});

const crawlerJob = z.enum([
  "ski-areas",
  "gelendes",
  "weathers",
  "forecasts",
  "snow-depths",
  "snow-falls",
  "latest-reports",
  "amedas",
]);

const envelope = {
  slot: timestampSchema,
  startedAt: timestampSchema,
  part: z.number().int().nonnegative(),
  totalParts: z.number().int().positive().max(100_000),
};
const observationDate = z.iso.datetime({ offset: true });

export const legacyCrawlerMutationSchema = z
  .discriminatedUnion("job", [
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("ski-areas"),
      ...envelope,
      results: z.array(skiArea).max(2_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("gelendes"),
      ...envelope,
      results: z.array(gelende).max(2_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("weathers"),
      ...envelope,
      results: z
        .array(
          z.strictObject({
            id: resortIdSchema,
            date: observationDate,
            source: z.string().url(),
            topData: weatherLevel,
            midData: weatherLevel,
            botData: weatherLevel,
          }),
        )
        .max(2_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("forecasts"),
      ...envelope,
      results: z
        .array(
          z.strictObject({
            id: resortIdSchema,
            source: z.string().url(),
            dateStart: z.string().max(200).nullable(),
            dateEnd: z.string().max(200).nullable(),
            topData: forecastRegion,
            middleData: forecastRegion,
            bottomData: forecastRegion,
          }),
        )
        .max(2_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("snow-depths"),
      ...envelope,
      resortIds: z.array(resortIdSchema).max(2_000),
      results: z
        .array(
          z.strictObject({
            id: resortIdSchema,
            date: observationDate,
            depth: z.number().int().nonnegative(),
          }),
        )
        .max(100_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("snow-falls"),
      ...envelope,
      resortIds: z.array(resortIdSchema).max(2_000),
      results: z
        .array(
          z.strictObject({
            id: resortIdSchema,
            date: observationDate,
            snowfall: z.number().int().nonnegative(),
          }),
        )
        .max(100_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("latest-reports"),
      ...envelope,
      results: z
        .array(
          z.strictObject({
            id: resortIdSchema,
            datetime: observationDate,
            snowfall: nullableInteger,
            tempBase: z.number().finite().nullable(),
            tempTop: z.number().finite().nullable(),
            overview: nullableText,
            precipitation: nullableText,
            wind: nullableText,
            visibility: nullableText,
          }),
        )
        .max(2_000),
    }),
    z.strictObject({
      operation: z.literal("legacy-result"),
      job: z.literal("amedas"),
      ...envelope,
      verifiedTypes: z
        .array(
          z.enum([
            "amds_snowd",
            "amds_snowf03h",
            "amds_snowf06h",
            "amds_snowf12h",
            "amds_snowf24h",
            "amds_snowf48h",
            "amds_snowf72h",
          ]),
        )
        .min(1)
        .max(7),
      results: z
        .array(
          z.strictObject({
            code: z.number().int(),
            latitude: z.number().finite().min(-90).max(90),
            longitude: z.number().finite().min(-180).max(180),
            type: z.enum([
              "amds_snowd",
              "amds_snowf03h",
              "amds_snowf06h",
              "amds_snowf12h",
              "amds_snowf24h",
              "amds_snowf48h",
              "amds_snowf72h",
            ]),
            value: z.number().finite(),
            fetchedAt: observationDate,
          }),
        )
        .max(100_000),
    }),
  ])
  .superRefine((input, context) => {
    if (input.part >= input.totalParts) {
      context.addIssue({
        code: "custom",
        message: "part must be less than totalParts",
        path: ["part"],
      });
    }
    if (
      input.job === "amedas" &&
      (input.part !== 0 || input.totalParts !== 1)
    ) {
      context.addIssue({
        code: "custom",
        message: "AMeDAS results must be sent as one part",
        path: ["totalParts"],
      });
    }
    if (input.job === "amedas") {
      const verifiedTypes = new Set(input.verifiedTypes);
      input.results.forEach((result, index) => {
        if (!verifiedTypes.has(result.type)) {
          context.addIssue({
            code: "custom",
            message: "Result type is not in verifiedTypes",
            path: ["results", index, "type"],
          });
        }
      });
    }
    if (input.job === "snow-depths" || input.job === "snow-falls") {
      const resortIds = new Set(input.resortIds);
      input.results.forEach((result, index) => {
        if (!resortIds.has(result.id)) {
          context.addIssue({
            code: "custom",
            message: "Result resort id is not in resortIds",
            path: ["results", index, "id"],
          });
        }
      });
    }
  });

export type LegacyCrawlerMutationInput = z.input<
  typeof legacyCrawlerMutationSchema
>;
export type LegacyCrawlerMutation = z.output<
  typeof legacyCrawlerMutationSchema
>;
export type LegacyJob = z.infer<typeof crawlerJob>;
export type LegacyRun = { slot: string; startedAt: string };
export type LegacyResort = {
  id: string;
  nameJa: string;
  nameEn: string | null;
  sources: string[];
};
