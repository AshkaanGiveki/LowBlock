import { afterEach, describe, expect, it, vi } from "vitest";
const { read, user } = vi.hoisted(() => ({ read: vi.fn(), user: vi.fn() }));
vi.mock("@/lib/football/intelligence/read", () => ({ readMatchIntelligence: read }));
vi.mock("@/lib/auth/session", () => ({ currentUserId: user }));
import { GET } from "@/app/api/matches/[matchId]/intelligence/route";

const request = new Request("http://localhost/api/matches/777/intelligence");
const context = { params: Promise.resolve({ matchId: "777" }) };
describe("Match Intelligence endpoint rollout enforcement", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
  it("does not read match data while production rollout is zero", async () => {
    vi.stubEnv("MATCH_INTELLIGENCE_ROLLOUT_PERCENT", "0");
    vi.stubEnv("NEXT_PUBLIC_LOWBLOCK_PREVIEW", "false");
    expect((await GET(request, context)).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
    expect(user).not.toHaveBeenCalled();
  });
  it("does not include guests in partial rollout", async () => {
    vi.stubEnv("MATCH_INTELLIGENCE_ROLLOUT_PERCENT", "25");
    vi.stubEnv("NEXT_PUBLIC_LOWBLOCK_PREVIEW", "false");
    user.mockResolvedValue(null);
    expect((await GET(request, context)).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });
  it("allows isolated preview without a user session", async () => {
    vi.stubEnv("MATCH_INTELLIGENCE_ROLLOUT_PERCENT", "0");
    vi.stubEnv("NEXT_PUBLIC_LOWBLOCK_PREVIEW", "true");
    read.mockResolvedValue(new Response("{}", { status: 200 }));
    expect((await GET(request, context)).status).toBe(200);
    expect(read).toHaveBeenCalledWith(request, context);
    expect(user).not.toHaveBeenCalled();
  });
});
