// GitHub Actions で専用クローラーの権限を持つトークンを用意する．
import { appendFileSync } from "node:fs";
import { deriveCrawlerApiToken } from "../../src/lib/internalDataApiToken.ts";

const token =
  process.env.CRAWLER_API_TOKEN?.trim() ||
  deriveCrawlerApiToken(process.env.API_BEARER_TOKEN ?? "");
const environment = process.env.GITHUB_ENV;
if (!environment || !/^[a-f0-9]{64}$/iu.test(token))
  throw new Error("Cannot configure the crawler API token in GitHub Actions");
console.log(`::add-mask::${token}`);
appendFileSync(environment, `CRAWLER_API_TOKEN=${token}\n`);
