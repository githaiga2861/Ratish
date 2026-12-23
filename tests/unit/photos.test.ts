import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import { expect, test } from "vitest";
import config from "../../next.config";
import { photos, photoUrl, type PhotoName } from "@/content/photos";

// Browser tests stub the photos, so this is what catches an address the image optimizer would refuse.
test.each(Object.keys(photos) as PhotoName[])("the image optimizer accepts the %s photo", (name) => {
  expect(hasRemoteMatch([], config.images!.remotePatterns!, new URL(photoUrl(name)))).toBe(true);
});
