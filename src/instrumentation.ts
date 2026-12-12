export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startEditRequestJobScheduler } = await import(
      "@/server/edit-requests/jobScheduler"
    );
    startEditRequestJobScheduler();
    const { startCommunityModerationScheduler } = await import(
      "@/server/community/moderation"
    );
    startCommunityModerationScheduler();
    const { startNewsWatchScheduler } = await import(
      "@/server/news-watch/scheduler"
    );
    startNewsWatchScheduler();
  }
}
