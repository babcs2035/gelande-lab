import { privatePhotoNotFoundResponse } from "@/server/community/photoHttp";
import { getCommunityAvatar } from "@/server/community/remoteClient";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ avatarId: string }> },
) {
  const { avatarId } = await params;
  if (!/^[a-z0-9]{20,40}$/.test(avatarId))
    return privatePhotoNotFoundResponse();
  return getCommunityAvatar(avatarId);
}
