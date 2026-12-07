// Persist validated legacy crawler datasets through model-specific transactions.
import { prisma } from "@/lib/prisma";
import {
  type LegacyCrawlerMutationInput,
  legacyCrawlerMutationSchema,
} from "@/server/crawler/legacyContract";

const sameValue = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

const sameRows = (
  left: readonly Record<string, unknown>[],
  right: readonly Record<string, unknown>[],
): boolean => {
  const stable = (rows: readonly Record<string, unknown>[]) =>
    rows.map(row => JSON.stringify(row)).sort();
  return sameValue(stable(left), stable(right));
};

/** Save one validated legacy result chunk in one transaction. */
export async function saveLegacyCrawlerResult(
  rawInput: LegacyCrawlerMutationInput,
): Promise<void> {
  const input = legacyCrawlerMutationSchema.parse(rawInput);

  await prisma.$transaction(
    async transaction => {
      if (input.job === "ski-areas") {
        for (const result of input.results) {
          const resort = await transaction.skiResort.findUnique({
            where: { id: result.id },
            select: {
              nameJa: true,
              nameEn: true,
              prefecture: true,
              town: true,
              latitude: true,
              longitude: true,
              topElevation: true,
              baseElevation: true,
              verticalDrop: true,
              numberOfCourses: true,
              longestCourse: true,
              steepestSlope: true,
              beginnersCoursesPercent: true,
              intermediateCoursesPercent: true,
              advancedCoursesPercent: true,
              courseImages: true,
              numberOfLifts: true,
              ropeways: true,
              gondolas: true,
              quadLifts: true,
              tripleLifts: true,
              pairLifts: true,
              singleLifts: true,
              otherLifts: true,
              weekdayOpen: true,
              weekdayClose: true,
              weekendOpen: true,
              weekendClose: true,
              timesComment: true,
              website: true,
              skiersPercent: true,
              snowboardersPercent: true,
              sources: true,
            },
          });
          const mergedData = {
            ...result.data,
            sources: [
              ...new Set([...(resort?.sources ?? []), ...result.data.sources]),
            ],
          };
          const { sources: currentSources, ...currentData } = resort ?? {};
          const { sources: nextSources, ...nextData } = mergedData;
          if (
            !resort ||
            !sameValue(currentData, nextData) ||
            !sameValue(currentSources, nextSources)
          ) {
            await transaction.skiResort.upsert({
              where: { id: result.id },
              create: { id: result.id, ...mergedData },
              update: mergedData,
            });
          }
          const tickets = result.tickets.map(ticket => ({
            name: ticket.name,
            priceAdult: ticket.priceAdult,
            priceChild: ticket.priceChild,
            priceOlderChild: ticket.priceOlderChild,
            priceSenior: ticket.priceSenior,
          }));
          const currentTickets = await transaction.ticket.findMany({
            where: { skiResortId: result.id },
            select: {
              name: true,
              priceAdult: true,
              priceChild: true,
              priceOlderChild: true,
              priceSenior: true,
            },
          });
          if (!sameRows(currentTickets, tickets)) {
            await transaction.ticket.deleteMany({
              where: { skiResortId: result.id },
            });
            if (tickets.length > 0) {
              await transaction.ticket.createMany({
                data: tickets.map(ticket => ({
                  skiResortId: result.id,
                  ...ticket,
                })),
              });
            }
          }
        }
        return;
      }

      if (input.job === "gelendes") {
        for (const result of input.results) {
          const resort = await transaction.skiResort.findUnique({
            where: { id: result.id },
            select: {
              descriptionShort: true,
              descriptionLong: true,
              outlineImages: true,
              condition: true,
              status: true,
              review: true,
              typeNotPressed: true,
              typePressed: true,
              typeBump: true,
              angleMax: true,
              angleAvg: true,
              liftCapacity: true,
              sources: true,
            },
          });
          if (!resort) continue;
          const resortData = {
            ...result.data,
            sources: resort.sources.includes(result.source)
              ? resort.sources
              : [...resort.sources, result.source],
          };
          const { sources: currentSources, ...currentData } = resort;
          const { sources: nextSources, ...nextData } = resortData;
          if (
            !sameValue(currentData, nextData) ||
            !sameValue(currentSources, nextSources)
          ) {
            await transaction.skiResort.update({
              where: { id: result.id },
              data: resortData,
            });
          }
          if (result.courses !== null && result.lifts !== null) {
            const currentCourses = await transaction.course.findMany({
              where: { skiResortId: result.id },
              select: {
                name: true,
                snowboard: true,
                difficulty: true,
                note: true,
              },
            });
            const currentLifts = await transaction.lift.findMany({
              where: { skiResortId: result.id },
              select: { name: true, type: true, distance: true, hood: true },
            });
            if (
              !sameRows(currentCourses, result.courses) ||
              !sameRows(currentLifts, result.lifts)
            ) {
              await transaction.course.deleteMany({
                where: { skiResortId: result.id },
              });
              await transaction.lift.deleteMany({
                where: { skiResortId: result.id },
              });
              if (result.courses.length > 0) {
                await transaction.course.createMany({
                  data: result.courses.map(course => ({
                    skiResortId: result.id,
                    ...course,
                  })),
                });
              }
              if (result.lifts.length > 0) {
                await transaction.lift.createMany({
                  data: result.lifts.map(lift => ({
                    skiResortId: result.id,
                    ...lift,
                  })),
                });
              }
            }
          }
        }
        return;
      }

      if (input.job === "weathers") {
        for (const result of input.results) {
          const date = new Date(result.date);
          const existing = await transaction.weather.findUnique({
            where: { skiResortId_date: { skiResortId: result.id, date } },
            select: {
              source: true,
              topData: true,
              midData: true,
              botData: true,
            },
          });
          const next = {
            source: result.source,
            topData: result.topData,
            midData: result.midData,
            botData: result.botData,
          };
          if (!sameValue(existing, next)) {
            await transaction.weather.upsert({
              where: { skiResortId_date: { skiResortId: result.id, date } },
              create: { skiResortId: result.id, date, ...next },
              update: next,
            });
          }
          const resort = await transaction.skiResort.findUnique({
            where: { id: result.id },
            select: { sources: true },
          });
          if (resort && !resort.sources.includes(result.source)) {
            await transaction.skiResort.update({
              where: { id: result.id },
              data: { sources: [...resort.sources, result.source] },
            });
          }
        }
        return;
      }

      if (input.job === "forecasts") {
        for (const result of input.results) {
          const existing = await transaction.forecast.findUnique({
            where: { skiResortId: result.id },
            select: {
              dateStart: true,
              dateEnd: true,
              topData: true,
              middleData: true,
              bottomData: true,
            },
          });
          const next = {
            dateStart: result.dateStart,
            dateEnd: result.dateEnd,
            topData: result.topData,
            middleData: result.middleData,
            bottomData: result.bottomData,
          };
          if (!sameValue(existing, next)) {
            await transaction.forecast.upsert({
              where: { skiResortId: result.id },
              create: { skiResortId: result.id, ...next },
              update: next,
            });
          }
          const resort = await transaction.skiResort.findUnique({
            where: { id: result.id },
            select: { sources: true },
          });
          if (resort && !resort.sources.includes(result.source)) {
            await transaction.skiResort.update({
              where: { id: result.id },
              data: { sources: [...resort.sources, result.source] },
            });
          }
        }
        return;
      }

      if (input.job === "snow-depths") {
        const ids = [...new Set(input.resortIds)];
        const existingResorts = await transaction.skiResort.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        });
        const validIds = existingResorts.map(resort => resort.id);
        for (const id of validIds) {
          const rows = input.results
            .filter(result => result.id === id)
            .map(result => ({
              date: new Date(result.date),
              depth: result.depth,
            }));
          const current = await transaction.snowDepthRecord.findMany({
            where: { skiResortId: id },
            select: { date: true, depth: true },
          });
          if (sameRows(current, rows)) continue;
          await transaction.snowDepthRecord.deleteMany({
            where: { skiResortId: id },
          });
          if (rows.length > 0) {
            await transaction.snowDepthRecord.createMany({
              data: rows.map(row => ({ skiResortId: id, ...row })),
            });
          }
        }
        return;
      }

      if (input.job === "snow-falls") {
        const ids = [...new Set(input.resortIds)];
        const existingResorts = await transaction.skiResort.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        });
        const validIds = existingResorts.map(resort => resort.id);
        for (const id of validIds) {
          const rows = input.results
            .filter(result => result.id === id)
            .map(result => ({
              date: new Date(result.date),
              snowfall: result.snowfall,
            }));
          const current = await transaction.snowFallRecord.findMany({
            where: { skiResortId: id },
            select: { date: true, snowfall: true },
          });
          if (sameRows(current, rows)) continue;
          await transaction.snowFallRecord.deleteMany({
            where: { skiResortId: id },
          });
          if (rows.length > 0) {
            await transaction.snowFallRecord.createMany({
              data: rows.map(row => ({ skiResortId: id, ...row })),
            });
          }
        }
        return;
      }

      if (input.job === "latest-reports") {
        for (const result of input.results) {
          const datetime = new Date(result.datetime);
          const { id, ...data } = result;
          const existing = await transaction.latestReport.findUnique({
            where: { skiResortId: id },
            select: {
              datetime: true,
              snowfall: true,
              tempBase: true,
              tempTop: true,
              overview: true,
              precipitation: true,
              wind: true,
              visibility: true,
            },
          });
          const next = { ...data, datetime };
          if (sameValue(existing, next)) continue;
          await transaction.latestReport.upsert({
            where: { skiResortId: id },
            create: { skiResortId: id, ...next },
            update: next,
          });
        }
        return;
      }

      if (input.verifiedTypes.length === 0) {
        throw new Error("AMeDAS verifiedTypes must not be empty");
      }
      if (
        input.part !== 0 ||
        input.totalParts !== 1 ||
        input.results.some(result => !input.verifiedTypes.includes(result.type))
      ) {
        throw new Error("AMeDAS result scope is inconsistent");
      }
      const current = await transaction.amedasData.findMany({
        where: { type: { in: input.verifiedTypes } },
        select: {
          code: true,
          latitude: true,
          longitude: true,
          type: true,
          value: true,
          fetchedAt: true,
        },
      });
      const next = input.results.map(result => ({
        code: result.code,
        latitude: result.latitude,
        longitude: result.longitude,
        type: result.type,
        value: result.value,
        fetchedAt: new Date(result.fetchedAt),
      }));
      if (sameRows(current, next)) return;
      await transaction.amedasData.deleteMany({
        where: { type: { in: input.verifiedTypes } },
      });
      if (next.length > 0) {
        await transaction.amedasData.createMany({ data: next });
      }
    },
    {
      isolationLevel: "Serializable",
      maxWait: 10_000,
      timeout: 120_000,
    },
  );
}
