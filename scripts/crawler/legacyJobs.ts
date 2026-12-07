/** Collect legacy crawler datasets on the worker and submit typed API batches. */
import {
  type LegacyCrawlerMutationInput,
  type LegacyJob,
  type LegacyResort,
  type LegacyRun,
  legacyCrawlerMutationSchema,
} from "@/server/crawler/legacyContract";

const MAX_SUBMISSION_BYTES = 3 * 1024 * 1024;

type SubmitLegacyMutation = (
  input: LegacyCrawlerMutationInput,
) => Promise<void>;
type ReadLegacyResorts = () => Promise<LegacyResort[]>;
type ResultGroup = { id: string; results: unknown[] };

const serializeMutation = (
  job: LegacyJob,
  run: LegacyRun,
  part: number,
  totalParts: number,
  results: unknown[],
  extra: Record<string, unknown>,
): LegacyCrawlerMutationInput =>
  legacyCrawlerMutationSchema.parse({
    operation: "legacy-result",
    job,
    ...run,
    part,
    totalParts,
    results,
    ...extra,
  });

const submitGroups = async (
  job: LegacyJob,
  run: LegacyRun,
  groups: ResultGroup[],
  send: SubmitLegacyMutation,
): Promise<void> => {
  const chunks: ResultGroup[][] = [];
  let current: ResultGroup[] = [];
  const fits = (candidate: ResultGroup[]): boolean => {
    const results = candidate.flatMap(group => group.results);
    const extra =
      job === "snow-depths" || job === "snow-falls"
        ? { resortIds: candidate.map(group => group.id) }
        : {};
    const payload = serializeMutation(job, run, 0, 1, results, extra);
    return (
      Buffer.byteLength(JSON.stringify(payload), "utf8") <= MAX_SUBMISSION_BYTES
    );
  };

  for (const group of groups) {
    if (!fits([group])) {
      throw new Error(
        `${job} の ${group.id} の結果が一度の送信上限を超えています。`,
      );
    }
    if (current.length > 0 && !fits([...current, group])) {
      chunks.push(current);
      current = [];
    }
    current.push(group);
  }
  if (current.length > 0 || chunks.length === 0) chunks.push(current);

  for (let part = 0; part < chunks.length; part += 1) {
    const chunk = chunks[part] ?? [];
    const extra =
      job === "snow-depths" || job === "snow-falls"
        ? { resortIds: chunk.map(group => group.id) }
        : {};
    const payload = serializeMutation(
      job,
      run,
      part,
      chunks.length,
      chunk.flatMap(group => group.results),
      extra,
    );
    const size = Buffer.byteLength(JSON.stringify(payload), "utf8");
    if (size > MAX_SUBMISSION_BYTES) {
      throw new Error(`${job} の送信データが上限を超えています: ${size} bytes`);
    }
    await send(payload);
  }
};

/** Return whether the supplied name is one of the DB-free legacy crawler jobs. */
export const isLegacyJob = (value: string): value is LegacyJob =>
  [
    "ski-areas",
    "gelendes",
    "weathers",
    "forecasts",
    "snow-depths",
    "snow-falls",
    "latest-reports",
    "amedas",
  ].includes(value);

/** Run a legacy crawler without DB access and submit its validated result. */
export async function runLegacyCrawlerJob(
  job: LegacyJob,
  run: LegacyRun,
  readResorts: ReadLegacyResorts,
  send: SubmitLegacyMutation,
): Promise<void> {
  if (job === "amedas") {
    const { collectRemoteAmedas } = await import(
      "@/private/scripts/crawlAmedas"
    );
    const { verifiedTypes, results } = await collectRemoteAmedas(run.startedAt);
    const payload = legacyCrawlerMutationSchema.parse({
      operation: "legacy-result",
      job,
      ...run,
      part: 0,
      totalParts: 1,
      verifiedTypes,
      results,
    });
    const size = Buffer.byteLength(JSON.stringify(payload), "utf8");
    if (size > MAX_SUBMISSION_BYTES) {
      throw new Error(
        `amedas の一括結果が送信上限を超えています: ${size} bytes`,
      );
    }
    await send(payload);
    return;
  }

  const resorts = await readResorts();
  if (job === "ski-areas") {
    const { collectRemoteSkiAreas } = await import(
      "@/private/scripts/crawlSkiAreas"
    );
    const { results } = await collectRemoteSkiAreas(resorts);
    await submitGroups(
      job,
      run,
      results.map(result => ({ id: result.id, results: [result] })),
      send,
    );
    return;
  }
  if (job === "gelendes") {
    const { collectRemoteGelendes } = await import(
      "@/private/scripts/crawlGelendes"
    );
    const { results } = await collectRemoteGelendes(resorts);
    await submitGroups(
      job,
      run,
      results.map(result => ({ id: result.id, results: [result] })),
      send,
    );
    return;
  }
  if (job === "weathers") {
    const { collectRemoteWeathers } = await import(
      "@/private/scripts/crawlWeathers"
    );
    const { results } = await collectRemoteWeathers(
      resorts,
      new Date(run.slot),
    );
    await submitGroups(
      job,
      run,
      results.map(result => ({ id: result.id, results: [result] })),
      send,
    );
    return;
  }
  if (job === "forecasts") {
    const { collectRemoteForecasts } = await import(
      "@/private/scripts/crawlForecasts"
    );
    const { results } = await collectRemoteForecasts(resorts);
    await submitGroups(
      job,
      run,
      results.map(result => ({ id: result.id, results: [result] })),
      send,
    );
    return;
  }
  if (job === "snow-depths") {
    const { collectRemoteSnowDepths } = await import(
      "@/private/scripts/crawlSnowDepths"
    );
    const { resortIds, results } = await collectRemoteSnowDepths(resorts);
    const recordsByResort = new Map<string, unknown[]>();
    for (const id of resortIds) recordsByResort.set(id, []);
    for (const result of results) {
      recordsByResort.get(result.id)?.push(result);
    }
    await submitGroups(
      job,
      run,
      [...recordsByResort].map(([id, records]) => ({ id, results: records })),
      send,
    );
    return;
  }
  if (job === "snow-falls") {
    const { collectRemoteSnowFalls } = await import(
      "@/private/scripts/crawlSnowFalls"
    );
    const { resortIds, results } = await collectRemoteSnowFalls(resorts);
    const recordsByResort = new Map<string, unknown[]>();
    for (const id of resortIds) recordsByResort.set(id, []);
    for (const result of results) {
      recordsByResort.get(result.id)?.push(result);
    }
    await submitGroups(
      job,
      run,
      [...recordsByResort].map(([id, records]) => ({ id, results: records })),
      send,
    );
    return;
  }
  const { collectRemoteLatestReports } = await import(
    "@/private/scripts/crawlLatestReports"
  );
  const { results } = await collectRemoteLatestReports(resorts);
  await submitGroups(
    job,
    run,
    results.map(result => ({ id: result.id, results: [result] })),
    send,
  );
}
